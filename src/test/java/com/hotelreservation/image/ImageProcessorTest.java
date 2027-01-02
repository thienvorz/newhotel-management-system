package com.hotelreservation.image;

import com.hotelreservation.exception.BusinessException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.core.io.ByteArrayResource;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.zip.CRC32;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The test photo has one colour per quarter: red, green, blue, yellow, in reading order. */
class ImageProcessorTest {

    private static final Map<Character, Color> COLORS = Map.of('R', Color.RED, 'G', Color.GREEN, 'B', Color.BLUE, 'Y', Color.YELLOW);

    private final ImageProcessor processor = new ImageProcessor();

    /** The quarters as the camera stored them, from the definition of the EXIF orientation tag. */
    @ParameterizedTest
    @CsvSource({"1,RGBY", "2,GRYB", "3,YBGR", "4,BYRG", "5,RBGY", "6,GYRB", "7,YGBR", "8,BRYG"})
    void turnsPhotosTheWayTheCameraWasHeld(int orientation, String stored) throws IOException {
        byte[] photo = withOrientation(encode(quarters(stored, 900, 600), "jpeg"), orientation);

        assertThat(quartersOf(process(photo, 96))).isEqualTo("RGBY");
    }

    /** Unlike a square, a photo on its side also swaps width and height. */
    @ParameterizedTest
    @CsvSource({"1,RGBY,900,600", "2,GRYB,900,600", "3,YBGR,900,600", "4,BYRG,900,600",
            "5,RBGY,600,900", "6,GYRB,600,900", "7,YGBR,600,900", "8,BRYG,600,900"})
    void wholePhotosKeepTheirProportionsHoweverTheCameraWasHeld(int orientation, String stored, int width, int height) throws IOException {
        byte[] file = withOrientation(encode(quarters(stored, 900, 600), "jpeg"), orientation);

        ImageProcessor.Photo photo = processor.whole(new ByteArrayResource(file), 1600, largest -> List.of(300, largest));

        assertThat(new int[]{photo.width(), photo.height()}).containsExactly(width, height);
        assertThat(photo.files()).containsOnlyKeys(300, width);
        BufferedImage small = ImageIO.read(new ByteArrayInputStream(photo.files().get(300)));
        assertThat(small.getHeight()).isEqualTo(300 * height / width);
        assertThat(quartersOf(small)).isEqualTo("RGBY");
        assertThat(quartersOf(ImageIO.read(new ByteArrayInputStream(photo.files().get(width))))).isEqualTo("RGBY");
    }

    @ParameterizedTest
    @CsvSource({"5000,2500,1600,800", "2500,5000,800,1600", "1601,10,1600,10", "1600,900,1600,900", "40,30,40,30", "9000,2,1600,1"})
    void wholePhotosAreReducedToFitButNeverEnlarged(int width, int height, int newWidth, int newHeight) throws IOException {
        byte[] file = encode(new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB), "png");

        ImageProcessor.Photo photo = processor.whole(new ByteArrayResource(file), 1600, List::of);

        assertThat(new int[]{photo.width(), photo.height()}).containsExactly(newWidth, newHeight);
        BufferedImage largest = ImageIO.read(new ByteArrayInputStream(photo.files().get(newWidth)));
        assertThat(new int[]{largest.getWidth(), largest.getHeight()}).containsExactly(newWidth, newHeight);
    }

    /** Java can't write WebP, so here is the test photo in its lossy and its lossless variant. */
    @ParameterizedTest
    @ValueSource(strings = {
            "UklGRr4AAABXRUJQVlA4ILIAAAAQCQCdASp4AFAAPrVSokwnJKMiKmgA4BaJYwDRuQr/DPTNfhz+EtCAV3/ugH9VAheNdBkqZmZihOVRLLD5wfddbUE95E4IZlj7FVVU4GuXGgAA/uy9iTNQ1bBf7ZQ8q0n/0nZiW1xckXr9u9EP1nuVYemnf8zDpp4ACjDdwWSLV+HpQcefUzkBCczV82IaM6L5zi61euG2UNzTFtoThY46bH9bmhrfUzDqiCAfe4tenAAA",
            "UklGRjoAAABXRUJQVlA4TC4AAAAvd8ATAB8gEEjaH3qN+RcQFPk/2vwHXySASIDEk570pJEDhIj+T8BpqZGEjhoJ"})
    void readsWebP(String base64) throws IOException {
        assertThat(quartersOf(process(Base64.getDecoder().decode(base64), 96))).isEqualTo("RGBY");
        assertThat(quartersOf(process(Base64.getDecoder().decode(base64), 10))).isEqualTo("RGBY"); // skips pixels
    }

    @Test
    void largePhotosAreReducedAndCroppedToTheMiddle() throws IOException {
        // Wide stripes of black at both ends, which a centred square must not contain.
        BufferedImage wide = new BufferedImage(4000, 1000, BufferedImage.TYPE_INT_RGB);
        for (int x = 1500; x < 2500; x++) for (int y = 0; y < 1000; y++) wide.setRGB(x, y, 0xFFFFFF);

        BufferedImage result = process(encode(wide, "jpeg"), 96);

        assertThat(result.getWidth()).isEqualTo(96);
        assertThat(result.getHeight()).isEqualTo(96);
        assertThat(new Color(result.getRGB(3, 48)).getRed()).isGreaterThan(240);
        assertThat(new Color(result.getRGB(92, 48)).getRed()).isGreaterThan(240);
    }

    @Test
    void transparencyBecomesWhite() throws IOException {
        BufferedImage result = process(encode(new BufferedImage(50, 50, BufferedImage.TYPE_INT_ARGB), "png"), 96);
        assertThat(new Color(result.getRGB(48, 48))).isEqualTo(Color.WHITE);
    }

    @Test
    void nothingButThePixelsSurvives() throws IOException {
        byte[] photo = withOrientation(encode(quarters("RGBY", 200, 200), "jpeg"), 1);
        byte[] script = "<script>alert(1)</script>".getBytes();
        byte[] both = Arrays.copyOf(photo, photo.length + script.length);
        System.arraycopy(script, 0, both, photo.length, script.length);

        String result = new String(processor.squares(new ByteArrayResource(both), 96).get(96), StandardCharsets.ISO_8859_1);

        assertThat(result).doesNotContain("Exif").doesNotContain("script");
    }

    @Test
    void aSmallFileClaimingToBeHugeIsRejectedWithoutDecodingIt() throws IOException {
        byte[] png = encode(quarters("RGBY", 10, 10), "png");
        // Width, height and checksum of the first block, which starts at byte 12.
        ByteBuffer.wrap(png).putInt(16, 60_000).putInt(20, 60_000);
        CRC32 crc = new CRC32();
        crc.update(png, 12, 17);
        ByteBuffer.wrap(png).putInt(29, (int) crc.getValue());

        assertThatThrownBy(() -> processor.squares(new ByteArrayResource(png), 96))
                .isInstanceOf(BusinessException.class).hasMessageContaining("50 megapixels");
    }

    @Test
    void damagedAndForeignFilesAreRejected() throws IOException {
        byte[] jpeg = encode(quarters("RGBY", 400, 400), "jpeg");
        byte[] png = encode(quarters("RGBY", 400, 400), "png");
        assertRejected(Arrays.copyOf(jpeg, 30), "can't be read");
        assertRejected(Arrays.copyOf(png, png.length / 2), "can't be read");
        assertRejected(encode(quarters("RGBY", 40, 40), "gif"), "JPEG, PNG or WebP");
        assertRejected("<svg onload='alert(1)'/>".getBytes(), "JPEG, PNG or WebP");
    }

    private void assertRejected(byte[] file, String message) {
        assertThatThrownBy(() -> processor.squares(new ByteArrayResource(file), 96))
                .isInstanceOf(BusinessException.class).hasMessageContaining(message);
    }

    private BufferedImage process(byte[] file, int width) throws IOException {
        return ImageIO.read(new ByteArrayInputStream(processor.squares(new ByteArrayResource(file), width).get(width)));
    }

    private static BufferedImage quarters(String colors, int width, int height) {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        for (int x = 0; x < width; x++) {
            for (int y = 0; y < height; y++) {
                char color = colors.charAt((y < height / 2 ? 0 : 2) + (x < width / 2 ? 0 : 1));
                image.setRGB(x, y, COLORS.get(color).getRGB());
            }
        }
        return image;
    }

    private static String quartersOf(BufferedImage image) {
        StringBuilder found = new StringBuilder();
        int left = image.getWidth() / 4, right = image.getWidth() * 3 / 4, top = image.getHeight() / 4, bottom = image.getHeight() * 3 / 4;
        for (int[] point : new int[][]{{left, top}, {right, top}, {left, bottom}, {right, bottom}}) {
            Color c = new Color(image.getRGB(point[0], point[1]));
            found.append(c.getBlue() > 128 ? 'B' : c.getRed() > 128 ? (c.getGreen() > 128 ? 'Y' : 'R') : 'G');
        }
        return found.toString();
    }

    private static byte[] encode(BufferedImage image, String format) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        assertThat(ImageIO.write(image, format, out)).isTrue();
        return out.toByteArray();
    }

    /** Inserts an EXIF block with only the orientation tag after the first two bytes of a JPEG. */
    private static byte[] withOrientation(byte[] jpeg, int orientation) {
        return ByteBuffer.allocate(jpeg.length + 36)
                .put(jpeg, 0, 2)
                .putShort((short) 0xFFE1).putShort((short) 34).put("Exif\0\0".getBytes())
                .put("MM\0*".getBytes()).putInt(8)
                .putShort((short) 1)
                .putShort((short) 0x0112).putShort((short) 3).putInt(1).putShort((short) orientation).putShort((short) 0)
                .putInt(0)
                .put(jpeg, 2, jpeg.length - 2)
                .array();
    }
}
