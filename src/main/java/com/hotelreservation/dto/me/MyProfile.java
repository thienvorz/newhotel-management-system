package com.hotelreservation.dto.me;

import com.hotelreservation.domain.User;
import com.hotelreservation.domain.enums.Role;

import java.util.UUID;

/** {@code phone} is null if not given, {@code photoId} if there is no photo; see /api/v1/images. */
public record MyProfile(String email, Role role, String fullName, String phone, UUID photoId) {

    public static MyProfile of(User user) {
        return new MyProfile(user.getEmail(), user.getRole(), user.getFullName(), user.getPhone(), user.getPhotoId());
    }
}
