import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ContactRow } from "../../components/ContactRow";
import { StatusChip, ToneChip, type ActivityStatus } from "../../components/StatusChip";
import { buttonStyles } from "../../components/ui";
import { formatRideTime } from "../../lib/dates";
import { FoodActions, FoodAmount } from "../food/food-shared";
import { ScheduleLine, showDate } from "../carpool/carpool-shared";
import { RideActions } from "../ride/RideActions";
import { PersonRow, Route, taka } from "../ride/RideCard";
import { itemPath, type FeedItem } from "./feed-api";
import styles from "./feed.module.css";

const TERMINAL = ["COMPLETED", "CANCELLED", "EXPIRED", "NOT_MARKED"];
const RUNNING = ["ACCEPTED", "IN_PROGRESS", "DISPUTED"];

export function ItemStatus({ item }: { item: FeedItem }) {
  const { t } = useTranslation();
  // B6a: a held carpool seat and a contract are both ACCEPTED
  if (item.kind === "CARPOOL_BOOKING" && item.status === "ACCEPTED") {
    return item.subStatus === "CONTRACT_ACTIVE" ? <ToneChip tone="indigo" label={t("carpool.contractActive")} /> : <ToneChip tone="amber" label={t("carpool.seatHeld")} />;
  }
  if (item.kind === "CARPOOL_POST" && item.carpool?.paused && item.status !== "CLOSED") return <ToneChip tone="grey" label={t("carpool.paused")} />;
  if (item.kind !== "RIDE_OFFER" && item.kind !== "CARPOOL_POST") return <StatusChip status={item.status as ActivityStatus} />;
  // A ride offer has its own post status (CLAUDE.md 5.1)
  const tone = item.status === "OPEN" ? "amber" : item.status === "FULL" ? "indigo" : "grey";
  return <ToneChip tone={tone} label={t(`ride.postStatus.${item.status}`)} />;
}

function kindLabel(item: FeedItem, t: (key: string, opts?: Record<string, unknown>) => string) {
  if (item.kind === "FOOD") return item.food?.restaurantName ?? t("food.detailTitle");
  if (item.kind === "CARPOOL_POST") return t("carpool.kind.post");
  if (item.kind === "CARPOOL_BOOKING") return t("carpool.kind.booking");
  if (item.kind === "CARPOOL_SESSION") return t("carpool.kind.session");
  if (item.kind === "RIDE_OFFER") return t("ride.kind.offer");
  if (item.kind === "RIDE_BOOKING") return t("activity.kind.booking");
  if (item.kind === "SERVICE") {
    if (item.service?.categoryCode) return t(`service.categories.${item.service.categoryCode}`, { defaultValue: item.service.categoryCode });
    return t("service.kind");
  }
  return t("ride.kind.request");
}

// One item in Activity (with the actions of proposal 12.2) or in Upcoming.
export function FeedCard({
  item,
  mode,
  countdown,
  onChanged,
}: {
  item: FeedItem;
  mode: "activity" | "upcoming";
  countdown?: string | null;
  onChanged?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const isOffer = item.kind === "RIDE_OFFER";
  const isFood = item.kind === "FOOD";
  const isCarpool = item.feature === "CARPOOL";
  const isService = item.feature === "SERVICE";
  const amount = isCarpool
    ? t(item.kind === "CARPOOL_POST" ? "carpool.priceFrom" : "carpool.perMonth", { amount: taka(item.amount, i18n.language) })
    : isOffer
      ? t("ride.perSeat", { amount: taka(item.amount, i18n.language) })
      : t("ride.total", { amount: taka(item.amount, i18n.language) });
  const featureLabel = isFood
    ? "activity.filters.food"
    : isCarpool
      ? "activity.filters.carpool"
      : isService
        ? "activity.filters.service"
        : "activity.filters.ride";
  const listsBookings = (isOffer && mode === "activity") || (item.kind === "CARPOOL_POST" && mode === "activity") || (item.kind === "CARPOOL_SESSION" && item.role === "REQUESTED");

  return (
    <article className={styles.card}>
      <Link to={itemPath(item)} className={styles.cardLink}>
        <span className={styles.top}>
          <span className={styles.kind}>
            {t(featureLabel)} · {kindLabel(item, t)}
          </span>
          <ItemStatus item={item} />
        </span>
        <span className={styles.when}>
          {formatRideTime(item.time, i18n.language)}
          {countdown && <span className={styles.countdown}>{countdown}</span>}
        </span>
        {isCarpool && item.carpool && <ScheduleLine daysOfWeek={item.carpool.daysOfWeek} departureMinute={item.carpool.departureMinute} />}
        <Route pickup={item.pickup} destination={item.destination} />
        <span className={styles.meta}>
          {isFood && item.food ? <FoodAmount foodPrice={item.food.foodPrice} deliveryCharge={item.food.deliveryCharge} /> : <span className={styles.amount}>{amount}</span>}
          {isFood && item.food && <span>{t("food.itemsLine", { items: item.food.items, count: item.food.quantity })}</span>}
          {item.kind === "RIDE_REQUEST" && item.seats !== null && <span>{t("ride.passengers", { count: item.seats })}</span>}
          {item.kind === "RIDE_BOOKING" && item.seats !== null && <span>{t("ride.seatsCount", { count: item.seats })}</span>}
          {isOffer && <span>{t("activity.passengersBooked", { count: item.activeBookings })}</span>}
          {item.kind === "CARPOOL_POST" && <span>{t("activity.passengersBooked", { count: item.activeBookings })}</span>}
          {item.kind === "CARPOOL_POST" && (item.carpool?.pendingRequests ?? 0) > 0 && <span>{t("carpool.requests.title", { count: item.carpool!.pendingRequests })}</span>}
          {item.kind === "CARPOOL_BOOKING" && item.carpool?.startDate && item.carpool.endDate && (
            <span>{t("carpool.contractLine", { from: showDate(item.carpool.startDate, i18n.language), until: showDate(item.carpool.endDate, i18n.language) })}</span>
          )}
          {item.kind === "CARPOOL_BOOKING" && item.carpool?.holdExpiresAt && <span>{t("carpool.holdUntil", { time: formatRideTime(item.carpool.holdExpiresAt, i18n.language) })}</span>}
          <span>{item.role === "REQUESTED" ? t("activity.roles.requested") : t("activity.roles.accepted")}</span>
        </span>
      </Link>

      {item.otherPerson && (
        <PersonRow
          person={item.otherPerson}
          caption={
            isService
              ? t(item.role === "REQUESTED" ? "service.role.accepter" : "service.role.requester")
              : isFood
                ? t(item.role === "REQUESTED" ? "food.role.accepter" : "food.role.requester")
                : item.kind === "RIDE_BOOKING" || isCarpool || item.role === "REQUESTED"
                  ? t("ride.role.rider")
                  : t("ride.role.passenger")
          }
        />
      )}
      <ContactRow phone={item.phone} name={item.otherPerson?.name} />
      {item.payment && (
        <span className={styles.meta}>
          <ToneChip tone={item.payment.status === "PAID" ? "green" : "amber"} label={t(`payment.status.${item.payment.status}`)} />
          <span>{item.payment.method ? t(`payment.methods.${item.payment.method}`) : t("payment.noMethod")}</span>
        </span>
      )}

      {listsBookings && item.bookings.length > 0 && (
        <ul className={styles.bookings} aria-label={t("ride.bookings.title", { count: item.bookings.length })}>
          {item.bookings.map((booking) => (
            <li key={booking.activityId} className={styles.booking}>
              <div className={styles.bookingTop}>
                {booking.passenger && (
                  <PersonRow person={booking.passenger} caption={isCarpool ? t("ride.role.passenger") : t("ride.seatsCount", { count: booking.seatsBooked })} />
                )}
                <StatusChip status={booking.status} />
              </div>
              <ContactRow phone={booking.phone} name={booking.passenger?.name} />
              <Link to={isCarpool ? `/carpool/bookings/${booking.activityId}` : `/ride/bookings/${booking.activityId}`} className={styles.textLink}>
                {t("ride.bookings.openOne")}
              </Link>
            </li>
          ))}
        </ul>
      )}

      {mode === "activity" && <Actions item={item} onChanged={onChanged ?? (() => undefined)} />}
    </article>
  );
}

// What the user can do, by status (proposal 12.2).
function Actions({ item, onChanged }: { item: FeedItem; onChanged: () => void }) {
  const { t } = useTranslation();
  const open = <Link to={itemPath(item)} className={buttonStyles.secondary}>{t("activity.actions.details")}</Link>;

  // B6a: carpool steps (accept, Agree, cancel a held seat) are on its pages
  if (item.kind === "CARPOOL_POST") {
    return (
      <div className={styles.actions}>
        {item.status !== "CLOSED" && (
          <Link to={`/carpool/posts/${item.id}/edit`} className={buttonStyles.secondary}>
            {item.activeBookings > 0 ? t("ride.actions.addSeats") : t("ride.actions.edit")}
          </Link>
        )}
        {open}
      </div>
    );
  }
  if (item.feature === "CARPOOL") {
    return (
      <div className={styles.actions}>
        {item.chatId && RUNNING.includes(item.status) && (
          <Link to={`/inbox/${item.chatId}`} className={buttonStyles.secondary}>
            {t("ride.actions.chat")}
          </Link>
        )}
        {open}
      </div>
    );
  }

  if (item.kind === "RIDE_OFFER") {
    const stillRunning = item.bookings.some((b) => RUNNING.includes(b.status));
    return (
      <div className={styles.actions}>
        {item.status !== "CLOSED" && (
          <Link to={`/ride/offers/${item.id}/edit`} className={buttonStyles.secondary}>
            {item.activeBookings > 0 ? t("ride.actions.addSeats") : t("ride.actions.edit")}
          </Link>
        )}
        {open}
        {item.status === "CLOSED" && !stillRunning && (
          <Link to={`/ride/offers/new?from=${item.id}`} className={buttonStyles.secondary}>
            {t("activity.actions.createAgain")}
          </Link>
        )}
      </div>
    );
  }

  if (item.status === "OPEN") {
    // Edit, raise the amount or delete: on the request page
    return (
      <div className={styles.actions}>
        {item.role === "REQUESTED" && (
          <Link to={`${itemPath(item)}/edit`} className={buttonStyles.secondary}>
            {t("ride.actions.edit")}
          </Link>
        )}
        {open}
      </div>
    );
  }

  if (item.status === "DISPUTED") {
    return (
      <div className={styles.actions}>
        <p className={styles.note}>{t("activity.disputeLater")}</p>
        {open}
      </div>
    );
  }

  if (TERMINAL.includes(item.status)) {
    return (
      <div className={styles.actions}>
        {item.review === "CAN_REVIEW" && (
          <Link to={`${itemPath(item)}#review`} className={buttonStyles.primary}>
            {t("review.leave")}
          </Link>
        )}
        {item.review === "REVIEWED" && <p className={styles.note}>{t("review.done")}</p>}
        {open}
        {(item.kind === "RIDE_REQUEST" || item.kind === "FOOD") && item.role === "REQUESTED" && (
          <Link to={`/${item.kind === "FOOD" ? "food" : "ride"}/requests/new?from=${item.id}`} className={buttonStyles.secondary}>
            {t("activity.actions.createAgain")}
          </Link>
        )}
      </div>
    );
  }

  // Food: the order, approval and receipt steps are on the request page
  if (item.kind === "FOOD") {
    return (
      <div className={styles.actions}>
        <FoodActions
          activityId={item.id}
          status={item.status as ActivityStatus}
          subStatus={item.subStatus}
          role={item.role === "REQUESTED" ? "REQUESTER" : "ACCEPTER"}
          completionRequestedBy={item.completionRequestedBy}
          chatId={item.chatId}
          onChanged={onChanged}
          sticky={false}
        />
        {open}
      </div>
    );
  }

  // Service: all actions (payment mode, start, deliver, confirm) live on the detail page
  if (item.kind === "SERVICE") {
    return (
      <div className={styles.actions}>
        {item.chatId && RUNNING.includes(item.status) && (
          <Link to={`/inbox/${item.chatId}`} className={buttonStyles.secondary}>
            {t("ride.actions.chat")}
          </Link>
        )}
        {open}
      </div>
    );
  }

  // ACCEPTED and IN_PROGRESS: rider-only Start Ride / End Ride, payment-aware
  const rideItemIsRider = item.kind === "RIDE_REQUEST" && item.role === "ACCEPTED";
  return (
    <div className={styles.actions}>
      <RideActions
        activityId={item.id}
        status={item.status as ActivityStatus}
        subStatus={item.subStatus}
        completionRequestedBy={item.completionRequestedBy}
        chatId={item.chatId}
        onChanged={onChanged}
        sticky={false}
        isRider={rideItemIsRider}
        startTime={item.time}
        paymentStatus={item.payment?.status ?? null}
      />
      {open}
    </div>
  );
}
