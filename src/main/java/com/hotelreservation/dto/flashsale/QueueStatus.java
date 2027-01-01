package com.hotelreservation.dto.flashsale;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * Where a customer stands in a sale's queue.
 *
 * @param ticket           identifies the customer when asking again, without signing in
 * @param ahead            customers in front; only while WAITING
 * @param secondsLeft      until the sale opens (LOBBY) or the turn to buy is over (ADMITTED)
 * @param roomsLeft        rooms nobody is paying for right now; not known in the LOBBY
 * @param pollAfterSeconds when to ask again; asking later than 45 seconds loses the place
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record QueueStatus(String ticket, State state, Long ahead, Long secondsLeft, Long roomsLeft, long pollAfterSeconds) {

    public enum State {
        /** The sale has not opened. The order is drawn at random, so being early gains nothing. */
        LOBBY,
        WAITING,
        /** May buy now. */
        ADMITTED
    }
}
