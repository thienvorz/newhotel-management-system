package com.hotelreservation.controller;

import com.hotelreservation.dto.auth.AuthResponse;
import com.hotelreservation.dto.me.ChangePasswordRequest;
import com.hotelreservation.dto.me.MyProfile;
import com.hotelreservation.dto.me.UpdateProfileRequest;
import com.hotelreservation.image.ImageService;
import com.hotelreservation.service.AuthService;
import com.hotelreservation.service.ProfileService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;

@Tag(name = "My account")
@RestController
@RequestMapping("/api/v1/me")
@RequiredArgsConstructor
public class MeController {

    private final ProfileService profileService;
    private final ImageService imageService;
    private final AuthService authService;

    @Operation(summary = "My profile")
    @GetMapping
    public MyProfile get(Authentication me) {
        return profileService.get(me.getName());
    }

    @Operation(summary = "Change my name and phone number")
    @PutMapping
    public MyProfile update(@Valid @RequestBody UpdateProfileRequest req, Authentication me) {
        return profileService.update(me.getName(), req);
    }

    @Operation(summary = "Upload or replace my photo: JPEG, PNG or WebP, at most 10 MB")
    @PutMapping(value = "/photo", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public MyProfile setPhoto(@RequestPart("file") MultipartFile file, Authentication me) throws IOException {
        return profileService.setPhoto(me.getName(), imageService.storeProfilePhoto(file));
    }

    @Operation(summary = "Remove my photo")
    @DeleteMapping("/photo")
    public MyProfile removePhoto(Authentication me) {
        return profileService.setPhoto(me.getName(), null);
    }

    @Operation(summary = "Change my password; every other device is signed out, this one gets new tokens")
    @PutMapping("/password")
    public AuthResponse changePassword(@Valid @RequestBody ChangePasswordRequest req, Authentication me, HttpServletRequest http) {
        return authService.changePassword(me.getName(), req, http.getRemoteAddr());
    }
}
