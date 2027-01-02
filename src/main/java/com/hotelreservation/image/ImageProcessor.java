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
import java.util.function.BiFunction;
import java.util.function.Consumer;
import java.util.function.IntFunction;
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

    /** JPEG files by width. The size is that of the largest. */
    public record Photo(int width, int height, Map<Integer, byte[]> files) {}

    /** The centred square of the photo as JPEG, in each of the given widths. */
    public Map<Integer, byte[]> squares(InputStreamSource upload, int... widths) throws IOException {
        BufferedImage square = read(upload, IntStream.of(widths).max().orElseThrow(), ImageProcessor::centredSquare);
        Map<Integer, byte[]> files = new TreeMap<>();
        for (int width : widths) files.put(width, jpeg(resize(square, width, width)));
        return files;
    }

    /**
     * The whole photo, reduced until neither side is longer than {@code maxSide}, but never enlarged.
     *
     * @param widths which widths to make, given the largest one
     */
    public Photo whole(InputStreamSource upload, int maxSide, IntFunction<List<Integer>> widths) throws IOException {
        BufferedImage largest = read(upload, maxSide, Rectangle::new);
        int width = largest.getWidth(), height = largest.getHeight();
        Map<Integer, byte[]> files = new TreeMap<>();
        for (int w : widths.apply(width)) {
            files.put(w, jpeg(resize(largest, w, Math.max(1, Math.round((float) height * w / width)))));
        }
        return new Photo(width, height, files);
    }

    /** Part of the photo, upright, and reduced if a side is longer than {@code maxSide}. */
    private BufferedImage read(InputStreamSource upload, int maxSide, BiFunction<Integer, Integer, Rectangle> part) throws IOException {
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
                    // Reduced before it is turned, as both make a copy.
                    return upright(readReduced(reader, part.apply(width, height), maxSide), orientation(upload));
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

    private static Rectangle centredSquare(int width, int height) {
        int side = Math.min(width, height);
        return new Rectangle((width - side) / 2, (height - side) / 2, side, side);
    }

    /** Skips pixels while decoding, so a large photo never has to fit in memory. */
    private static BufferedImage readReduced(ImageReader reader, Rectangle part, int maxSide) throws IOException {
        int longer = Math.max(part.width, part.height);
        // At most three times the size wanted, yet enough pixels for resize() to average.
        int step = Math.ceilDiv(longer, 3 * maxSide);
        ImageReadParam param = reader.getDefaultReadParam();
        param.setSourceRegion(part);
        param.setSourceSubsampling(step, step, 0, 0);
        BufferedImage image = unreadableOr(() -> reader.read(0, param));
        if (longer <= maxSide) return image;
        double scale = (double) maxSide / longer;
        return resize(image, Math.max(1, (int) Math.round(part.width * scale)), Math.max(1, (int) Math.round(part.height * scale)));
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
    private static BufferedImage upright(BufferedImage image, int orientation) {
        int w = image.getWidth(), h = image.getHeight();
        AffineTransform turn = switch (orientation) { // each row: x' = a*x + c*y + e, y' = b*x + d*y + f
            case 2 -> new AffineTransform(-1, 0, 0, 1, w, 0);
            case 3 -> new AffineTransform(-1, 0, 0, -1, w, h);
            case 4 -> new AffineTransform(1, 0, 0, -1, 0, h);
            case 5 -> new AffineTransform(0, 1, 1, 0, 0, 0);
            case 6 -> new AffineTransform(0, 1, -1, 0, h, 0);
            case 7 -> new AffineTransform(0, -1, -1, 0, h, w);
            case 8 -> new AffineTransform(0, -1, 1, 0, 0, w);
            default -> new AffineTransform();
        };
        boolean onItsSide = orientation >= 5 && orientation <= 8;
        return draw(onItsSide ? h : w, onItsSide ? w : h, g -> g.drawImage(image, turn, null));
    }

    /** In halves, because one big step would look at only some of the pixels. */
    private static BufferedImage resize(BufferedImage image, int width, int height) {
        BufferedImage current = image;
        while (current.getWidth() > width * 2) current = scaled(current, current.getWidth() / 2, Math.max(1, current.getHeight() / 2));
        return scaled(current, width, height);
    }

    private static BufferedImage scaled(BufferedImage image, int width, int height) {
        return draw(width, height, g -> g.drawImage(image, 0, 0, width, height, null));
    }

    private static BufferedImage draw(int width, int height, Consumer<Graphics2D> drawing) {
        BufferedImage canvas = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = canvas.createGraphics();
        try {
            g.setColor(Color.WHITE);
            g.fillRect(0, 0, width, height);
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
