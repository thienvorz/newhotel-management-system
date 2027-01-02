package com.hotelreservation.mapper;

import com.hotelreservation.domain.Hotel;
import com.hotelreservation.domain.HotelPhoto;
import com.hotelreservation.dto.hotel.HotelResponse;
import com.hotelreservation.dto.hotel.PhotoResponse;
import org.mapstruct.Mapper;

@Mapper(componentModel = "spring")
public interface HotelMapper {
    HotelResponse toResponse(Hotel hotel);

    default PhotoResponse toResponse(HotelPhoto photo) {
        return PhotoResponse.of(photo.getId(), photo.getWidth(), photo.getHeight());
    }
}
