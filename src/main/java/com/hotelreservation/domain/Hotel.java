package com.hotelreservation.domain;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OrderBy;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

@Entity
@Table(name = "hotels")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Hotel extends BaseEntity {

    @Column(nullable = false)
    private String name;

    @Column(columnDefinition = "text")
    private String description;

    @Column(nullable = false)
    private String city;

    private String address;

    @Column(name = "star_rating", nullable = false)
    private int starRating;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "manager_id", nullable = false)
    private User manager;

    @Column(nullable = false)
    @Builder.Default
    private boolean active = true;

    @Column(length = 32)
    private String phone;

    /** Times are text, as they are on the hotel's clock and must not be shifted between time zones. */
    @Column(name = "check_in_time", length = 5)
    private String checkInTime;

    @Column(name = "check_out_time", length = 5)
    private String checkOutTime;

    @Column(name = "house_rules", columnDefinition = "text")
    private String houseRules;

    /** The cover first. */
    @OneToMany(mappedBy = "hotel")
    @OrderBy("position")
    @Builder.Default
    private List<HotelPhoto> photos = new ArrayList<>();

    /**
     * Not written by Hibernate: saving a hotel writes every column, and would put back the old
     * number if a photo was added in the meantime. See HotelPhotoService.
     */
    @Column(name = "photos_version", insertable = false, updatable = false)
    private long photosVersion;

    @ElementCollection(fetch = FetchType.LAZY)
    @CollectionTable(name = "hotel_amenities", joinColumns = @JoinColumn(name = "hotel_id"))
    @Column(name = "amenity_id")
    @Builder.Default
    private Set<Long> amenityIds = new HashSet<>();

    /** Raised on every change, except to the photos. */
    @Version
    private Long version;
}
