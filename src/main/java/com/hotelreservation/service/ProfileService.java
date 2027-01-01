package com.hotelreservation.service;

import com.hotelreservation.domain.User;
import com.hotelreservation.dto.me.MyProfile;
import com.hotelreservation.dto.me.UpdateProfileRequest;
import com.hotelreservation.exception.ResourceNotFoundException;
import com.hotelreservation.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

/** Changes lock the user: saving one writes every column back, which could undo a simultaneous password change. */
@Service
@RequiredArgsConstructor
public class ProfileService {

    private final UserRepository userRepository;

    @Transactional(readOnly = true)
    public MyProfile get(String email) {
        return userRepository.findByEmail(email).map(MyProfile::of).orElseThrow(ProfileService::gone);
    }

    @Transactional
    public MyProfile update(String email, UpdateProfileRequest req) {
        User user = userRepository.findByEmailForUpdate(email).orElseThrow(ProfileService::gone);
        user.setFullName(req.fullName());
        user.setPhone(req.phone());
        return MyProfile.of(user);
    }

    /** The previous photo is left for the cleanup job, see ImageService. */
    @Transactional
    public MyProfile setPhoto(String email, UUID photoId) {
        User user = userRepository.findByEmailForUpdate(email).orElseThrow(ProfileService::gone);
        user.setPhotoId(photoId);
        return MyProfile.of(user);
    }

    private static ResourceNotFoundException gone() {
        return new ResourceNotFoundException("This account no longer exists");
    }
}
