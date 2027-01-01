package com.hotelreservation.image;

import com.hotelreservation.exception.BusinessException;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.BucketAlreadyExistsException;
import software.amazon.awssdk.services.s3.model.BucketAlreadyOwnedByYouException;
import software.amazon.awssdk.services.s3.model.NoSuchBucketException;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;

import java.net.URI;
import java.time.Duration;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;

/**
 * JPEG files in any storage that speaks the S3 protocol, so every instance sees the same ones.
 * Nothing connects before the first photo: without storage the rest of the app still works.
 */
@Slf4j
@Component
public class ImageStore {

    private final S3Client s3;
    private final String bucket;

    public ImageStore(@Value("${app.images.storage.endpoint}") URI endpoint,
                      @Value("${app.images.storage.region}") String region,
                      @Value("${app.images.storage.access-key}") String accessKey,
                      @Value("${app.images.storage.secret-key}") String secretKey,
                      @Value("${app.images.storage.bucket}") String bucket) {
        this.bucket = bucket;
        this.s3 = S3Client.builder()
                .endpointOverride(endpoint)
                .region(Region.of(region))
                .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create(accessKey, secretKey)))
                .forcePathStyle(true) // host/bucket/key; the default bucket.host/key needs a DNS name per bucket
                .httpClientBuilder(UrlConnectionHttpClient.builder().connectionTimeout(Duration.ofSeconds(2)))
                .overrideConfiguration(c -> c.apiCallTimeout(Duration.ofSeconds(10)))
                .build();
    }

    public void put(UUID id, int size, byte[] jpeg) {
        call(() -> {
            try {
                return upload(id, size, jpeg);
            } catch (NoSuchBucketException e) { // the first photo ever
                createBucket();
                return upload(id, size, jpeg);
            }
        });
    }

    public Optional<byte[]> get(UUID id, int size) {
        return call(() -> {
            try {
                return Optional.of(s3.getObjectAsBytes(r -> r.bucket(bucket).key(key(id, size))).asByteArray());
            } catch (NoSuchKeyException | NoSuchBucketException e) {
                return Optional.empty();
            }
        });
    }

    /** Every size of this photo. Deleting one that isn't there is fine. */
    public void delete(UUID id) {
        call(() -> {
            try {
                s3.listObjectsV2(r -> r.bucket(bucket).prefix(id + "/")).contents()
                        .forEach(o -> s3.deleteObject(r -> r.bucket(bucket).key(o.key())));
            } catch (NoSuchBucketException e) {
                log.debug("Nothing was ever stored");
            }
            return null;
        });
    }

    private Object upload(UUID id, int size, byte[] jpeg) {
        return s3.putObject(r -> r.bucket(bucket).key(key(id, size)).contentType("image/jpeg"), RequestBody.fromBytes(jpeg));
    }

    private void createBucket() {
        try {
            s3.createBucket(r -> r.bucket(bucket));
        } catch (BucketAlreadyOwnedByYouException | BucketAlreadyExistsException e) {
            log.debug("Another upload created the bucket first");
        }
    }

    private static String key(UUID id, int size) {
        return id + "/" + size + ".jpg";
    }

    private static <T> T call(Supplier<T> request) {
        try {
            return request.get();
        } catch (SdkException e) {
            log.error("Image storage failed", e);
            throw new BusinessException("Photos are not available right now, please try again later", HttpStatus.SERVICE_UNAVAILABLE);
        }
    }
}
