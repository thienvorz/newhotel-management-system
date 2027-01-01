package com.hotelreservation.image;

import com.drew.imaging.ImageMetadataReader;
import com.drew.imaging.ImageProcessingException;
import com.drew.metadata.MetadataException;
import com.drew.metadata.exif.ExifIFD0Directory;
import com.hotelreservation.exception.BusinessException;
import com.twelvemonkeys.imageio.plugins.webp.WebPImageReaderSpi;
import org.springframework.core.io.InputStreamSource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReadParam;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.spi.ImageReaderSpi;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.MemoryCacheImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.Rectangle;
import java.awt.RenderingHints;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.Semaphore;
import java.util.function.Consumer;
import java.util.stream.IntStream;

/**
 * Turns an uploaded file nobody should trust into small JPEGs. They are drawn anew from the pixels,
 * so nothing else in the file survives: no GPS position, no script hidden behind an image header.
 */
@Component
public class ImageProcessor {

    static final int MAX_PIXELS = 50_000_000;

    /** The only decoders an upload can reach. The file's content picks one; its name and type are ignored. */
    private static final List<ImageReaderSpi> DECODERS = List.of(
            builtInDecoder("jpeg"), builtInDecoder("png"), new WebPImageReaderSpi());

    /**
     * Decoding takes memory per pixel, so that is what gets shared out: many small photos are
     * decoded at the same time, or one that is as large as allowed.
     */
    private final Semaphore pixels = new Semaphore(MAX_PIXELS, true);

    /** The centred square of the photo as JPEG, in each of the given widths. */
    public Map<Integer, byte[]> squares(InputStreamSource upload, int... widths) throws IOException {
        try (var file = upload.getInputStream(); ImageInputStream in = new MemoryCacheImageInputStream(file)) {
            ImageReader reader = readerFor(in);
            try {
                reader.setInput(in, true, true);
                // The header is enough for this. A few KB can claim to hold gigabytes of pixels.
                int width = unreadableOr(() -> reader.getWidth(0));
                int height = unreadableOr(() -> reader.getHeight(0));
                if ((long) width * height > MAX_PIXELS) {
                    throw new BusinessException("The photo may have at most 50 megapixels", HttpStatus.BAD_REQUEST);
                }

                pixels.acquireUninterruptibly(width * height);
                try {
                    int largest = IntStream.of(widths).max().orElseThrow();
                    BufferedImage square = upright(readSquare(reader, width, height, largest), orientation(upload));
                    Map<Integer, byte[]> result = new TreeMap<>();
                    for (int size : widths) result.put(size, jpeg(resize(square, size)));
                    return result;
                } finally {
                    pixels.release(width * height);
                }
            } finally {
                reader.dispose();
            }
        }
    }

    private static ImageReader readerFor(ImageInputStream in) throws IOException {
        for (ImageReaderSpi decoder : DECODERS) {
            if (unreadableOr(() -> decoder.canDecodeInput(in))) return decoder.createReaderInstance();
        }
        throw new BusinessException("Please choose a JPEG, PNG or WebP photo", HttpStatus.BAD_REQUEST);
    }

    /** Skips pixels while decoding, so a large photo never has to fit in memory. */
    private static BufferedImage readSquare(ImageReader reader, int width, int height, int target) throws IOException {
        int side = Math.min(width, height);
        int step = Math.max(1, side / (2 * target)); // at least twice the target, for resize() to average
        ImageReadParam param = reader.getDefaultReadParam();
        param.setSourceRegion(new Rectangle((width - side) / 2, (height - side) / 2, side, side));
        param.setSourceSubsampling(step, step, 0, 0);
        return unreadableOr(() -> reader.read(0, param));
    }

    /** Cameras store the pixels as the sensor saw them and note in the EXIF data how to turn them. */
    private static int orientation(InputStreamSource upload) throws IOException {
        try (var file = upload.getInputStream()) {
            var exif = ImageMetadataReader.readMetadata(file).getFirstDirectoryOfType(ExifIFD0Directory.class);
            return exif == null || !exif.containsTag(ExifIFD0Directory.TAG_ORIENTATION) ? 1
                    : exif.getInt(ExifIFD0Directory.TAG_ORIENTATION);
        } catch (ImageProcessingException | MetadataException | RuntimeException e) {
            return 1; // the photo itself was fine
        }
    }

    /** Also replaces transparency, which JPEG lacks, with white. */
    private static BufferedImage upright(BufferedImage square, int orientation) {
        int n = square.getWidth();
        AffineTransform turn = switch (orientation) { // each row: x' = a*x + c*y + e, y' = b*x + d*y + f
            case 2 -> new AffineTransform(-1, 0, 0, 1, n, 0);
            case 3 -> new AffineTransform(-1, 0, 0, -1, n, n);
            case 4 -> new AffineTransform(1, 0, 0, -1, 0, n);
            case 5 -> new AffineTransform(0, 1, 1, 0, 0, 0);
            case 6 -> new AffineTransform(0, 1, -1, 0, n, 0);
            case 7 -> new AffineTransform(0, -1, -1, 0, n, n);
            case 8 -> new AffineTransform(0, -1, 1, 0, 0, n);
            default -> new AffineTransform();
        };
        return draw(n, g -> g.drawImage(square, turn, null));
    }

    /** In halves, because one big step would look at only some of the pixels. */
    private static BufferedImage resize(BufferedImage square, int size) {
        BufferedImage current = square;
        while (current.getWidth() > size * 2) current = scaled(current, current.getWidth() / 2);
        return scaled(current, size);
    }

    private static BufferedImage scaled(BufferedImage square, int size) {
        return draw(size, g -> g.drawImage(square, 0, 0, size, size, null));
    }

    private static BufferedImage draw(int size, Consumer<Graphics2D> drawing) {
        BufferedImage canvas = new BufferedImage(size, size, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = canvas.createGraphics();
        try {
            g.setColor(Color.WHITE);
            g.fillRect(0, 0, size, size);
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            drawing.accept(g);
        } finally {
            g.dispose();
        }
        return canvas;
    }

    private static byte[] jpeg(BufferedImage image) throws IOException {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (var out = new MemoryCacheImageOutputStream(bytes)) {
            ImageWriteParam param = writer.getDefaultWriteParam();
            param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            param.setCompressionQuality(0.85f);
            writer.setOutput(out);
            writer.write(null, new IIOImage(image, null, null), param);
        } finally {
            writer.dispose();
        }
        return bytes.toByteArray();
    }

    private interface Decoding<T> { T run() throws IOException; }

    /** Damaged files make decoders fail in every way they can, not only with an IOException. */
    private static <T> T unreadableOr(Decoding<T> decoding) {
        try {
            return decoding.run();
        } catch (IOException | RuntimeException e) {
            throw new BusinessException("This photo is damaged or can't be read", HttpStatus.BAD_REQUEST);
        }
    }

    private static ImageReaderSpi builtInDecoder(String format) {
        return ImageIO.getImageReadersByFormatName(format).next().getOriginatingProvider();
    }
}
