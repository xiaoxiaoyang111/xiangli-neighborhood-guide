package com.xiangli.community;

import com.xiangli.shared.PortfolioRead;
import com.xiangli.account.Accounts;
import java.io.IOException;
import java.util.List;
import java.util.UUID;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api")
class ImageController {
    private final Accounts accounts;
    private final NoteImages images;
    private final Community community;

    ImageController(Accounts accounts, NoteImages images, Community community) {
        this.accounts=accounts; this.images=images; this.community=community;
    }

    @PostMapping(value="/me/note-images", consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    NoteImages.Saved save(@RequestParam MultipartFile image, @RequestHeader(required=false) String authorization) throws IOException {
        long owner=accounts.require(authorization,Accounts.Role.CONSUMER).id();
        return images.save(owner,image.getBytes());
    }

    @PortfolioRead
    @GetMapping("/blogs/{id}/images")
    List<String> list(@PathVariable long id) {
        community.blog(id,0);
        return images.images(id);
    }

    @PortfolioRead
    @GetMapping("/note-images/{id}")
    ResponseEntity<byte[]> image(@PathVariable UUID id) {
        var asset=images.view(id);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .header("X-Content-Type-Options","nosniff").header("Content-Security-Policy","default-src 'none'; sandbox")
                .contentType(MediaType.parseMediaType(asset.mediaType())).body(asset.payload());
    }
}
