package com.xiangli.shared;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Locale;
import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;
import org.springframework.http.HttpStatus;

public final class ImageFiles {
    private ImageFiles() {}

    public static String validate(byte[] bytes) {
        if (bytes.length == 0) throw invalid();
        if (bytes.length > 2_097_152) {
            throw new ApiProblem(HttpStatus.CONTENT_TOO_LARGE, "INVALID_IMAGE_SIZE", "单张图片限 2 MB");
        }
        try (var input = new MemoryCacheImageInputStream(new ByteArrayInputStream(bytes))) {
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw invalid();
            var reader = readers.next();
            try {
                reader.setInput(input, true, true);
                String format = reader.getFormatName().toLowerCase(Locale.ROOT);
                int width = reader.getWidth(0), height = reader.getHeight(0);
                if (width < 1 || height < 1 || width > 4096 || height > 4096 || (long) width * height > 12_000_000) {
                    throw invalid();
                }
                return switch (format) {
                    case "jpeg" -> "image/jpeg";
                    case "png" -> "image/png";
                    default -> throw invalid();
                };
            } finally {
                reader.dispose();
            }
        } catch (IOException error) {
            throw invalid();
        }
    }

    private static ApiProblem invalid() {
        return new ApiProblem(HttpStatus.BAD_REQUEST, "INVALID_IMAGE", "请选择尺寸合适的 JPEG 或 PNG 图片");
    }
}
