// The touch controls (docs/PHONE.md §3): a floating stick for the directions, an input source the
// tick samples beside the keyboard. Touch produces controls, never
// keys, so a touch schedule journals as the same controls on keys do (A2).

import { CONTROL_BITS, type InputSource } from "./input";
import { element } from "./page";
import { load, save, type Storage } from "./storage";

/** The parameters of docs/PHONE.md §3.4, in CSS px, degrees and ticks. */
export interface TouchParams {
  /** The stick sends no direction this close to its origin. */
  deadZone: number;
  /** The stick's origin follows the finger once it is farther than this. */
  follow: number;
  /** The width of the band centered on each diagonal. */
  band: number;
}

/** docs/PHONE.md §3.4's defaults. */
export const TOUCH_DEFAULTS: TouchParams = { deadZone: 12, follow: 48, band: 20 };

const { up: UP, down: DOWN, left: LEFT, right: RIGHT } = CONTROL_BITS;
const DIRECTIONS = UP | DOWN | LEFT | RIGHT;
/** The direction at each quarter turn counterclockwise from right. */
const QUARTERS = [RIGHT, UP, LEFT, DOWN];

/** The direction nearest `angle`, in degrees counterclockwise from right. */
function nearest(angle: number): number {
  return QUARTERS[(((Math.round(angle / 90) % 4) + 4) % 4)] as number;
}

/** The directions the stick sends at `distance` from its origin and `angle` degrees
 *  counterclockwise from right, given the direction it sent on the previous sample, as R4.5-1
 *  resolves it (docs/PHONE.md §3.2): none inside the dead zone; in the band centered on a diagonal,
 *  both adjacent directions when one of them is that direction; otherwise the nearest direction. */
export function stickBits(angle: number, distance: number, previous: number, params: TouchParams = TOUCH_DEFAULTS): number {
  if (distance <= params.deadZone) return 0;
  const diagonal = Math.round((angle - 45) / 90) * 90 + 45;
  const pair = nearest(diagonal - 45) | nearest(diagonal + 45);
  const inBand = Math.abs(angle - diagonal) <= params.band / 2;
  return inBand && (pair & previous) !== 0 ? pair : nearest(angle);
}

export type Point = { x: number; y: number };

/** The stick's origin once the finger is at `finger`: it follows the finger at `radius`, once the
 *  finger is farther than that. */
function followed(origin: Point, finger: Point, radius: number): Point {
  const distance = Math.hypot(finger.x - origin.x, finger.y - origin.y);
  if (distance <= radius) return origin;
  const pull = 1 - radius / distance;
  return { x: origin.x + (finger.x - origin.x) * pull, y: origin.y + (finger.y - origin.y) * pull };
}

/** A pad's box in client coordinates, as getBoundingClientRect gives it. */
export type Box = Pick<DOMRect, "left" | "top" | "right" | "bottom">;
/** What the controls read of a PointerEvent. */
type TouchPointer = Pick<PointerEvent, "pointerId" | "clientX" | "clientY">;

function inside({ x, y }: Point, box: Box): boolean {
  return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
}

/** The touch controls' pointers, sampled once per tick (docs/PHONE.md §3.4). The first pointer
 *  that lands on the stick's pad steers, its origin where it landed; any other holds nothing. */
export class TouchControls implements InputSource {
  private stick: { pointerId: number; origin: Point; at: Point } | undefined;
  /** The direction of the previous sample, as R4.5-1 resolves it, for the diagonal bands. */
  private previous = 0;
  /** The controls held after the last event, and those pressed since the last sample: as for
   *  keys, a tap shorter than a tick still counts once; for the stick, a flick, the directions it
   *  sent last before it stopped sending any, if it began sending them since the last sample. */
  private heldBefore = 0;
  private tapped = 0;

  constructor(
    private readonly stickBox: () => Box,
    private readonly params: TouchParams = TOUCH_DEFAULTS,
    private readonly changed: () => void = () => undefined,
  ) {}

  down({ pointerId, clientX: x, clientY: y }: TouchPointer): void {
    const at = { x, y };
    if (this.stick !== undefined || !inside(at, this.stickBox())) return;
    this.stick = { pointerId, origin: at, at };
    this.update();
  }

  move({ pointerId, clientX: x, clientY: y }: TouchPointer): void {
    if (this.stick?.pointerId !== pointerId) return;
    const at = { x, y };
    this.stick = { pointerId, origin: followed(this.stick.origin, at, this.params.follow), at };
    this.update();
  }

  /** The pointer is up, cancelled or lost: it holds nothing from the next sample on. */
  release(pointerId: number): void {
    if (this.stick?.pointerId !== pointerId) return;
    this.stick = undefined;
    this.update();
  }

  /** The browser took the pointer over: what it held does not count, not even as a tap. */
  cancel(pointerId: number): void {
    const held = this.held();
    this.release(pointerId);
    this.tapped &= ~held | this.held();
  }

  /** Releases every pointer, for example when the page is hidden. */
  clear(): void {
    this.stick = undefined;
    this.previous = 0;
    this.heldBefore = 0;
    this.tapped = 0;
    this.changed();
  }

  /** The directions the stick holds now. */
  held(): number {
    if (this.stick === undefined) return 0;
    const dx = this.stick.at.x - this.stick.origin.x;
    const dy = this.stick.at.y - this.stick.origin.y;
    return stickBits((Math.atan2(-dy, dx) * 180) / Math.PI, Math.hypot(dx, dy), this.previous, this.params);
  }

  /** The tick's sample: the directions held now or flicked since the last sample. */
  sample(): number {
    const mask = this.held() | this.tapped;
    const sent = mask & DIRECTIONS;
    this.previous = (sent & this.previous) !== 0 ? this.previous : sent & -sent;
    this.tapped = 0;
    this.heldBefore = this.held();
    this.changed();
    return mask;
  }

  /** The stick's origin and finger, while a pointer steers. */
  get stickAt(): { origin: Point; at: Point } | undefined {
    return this.stick;
  }

  private update(): void {
    const held = this.held();
    this.tapped |= held & ~this.heldBefore;
    if ((held & DIRECTIONS) !== 0) this.tapped &= held | ~DIRECTIONS;
    this.heldBefore = held;
    this.changed();
  }
}

/** The events that release a pointer, and those that release every control. */
export const POINTER_RELEASES = ["pointerup", "pointercancel", "lostpointercapture"] as const;
export const PAGE_RELEASES = ["blur", "pagehide"] as const;

/** Feeds `controls` the pointers that go down on `root`, the controls' element, and follows them
 *  on `page`, wherever they move or end; releases every control on `page`'s blur and pagehide and
 *  when `doc` turns hidden. */
export function listenTouch(
  controls: TouchControls,
  root: EventTarget,
  page: EventTarget = window,
  doc: EventTarget & Pick<Document, "visibilityState"> = document,
): void {
  root.addEventListener("pointerdown", (event) => controls.down(event as PointerEvent));
  page.addEventListener("pointermove", (event) => controls.move(event as PointerEvent));
  for (const type of POINTER_RELEASES) page.addEventListener(type, (event) => controls[type === "pointercancel" ? "cancel" : "release"]((event as PointerEvent).pointerId));
  for (const type of PAGE_RELEASES) page.addEventListener(type, () => controls.clear());
  doc.addEventListener("visibilitychange", () => {
    if (doc.visibilityState === "hidden") controls.clear();
  });
}

/** Places `part` at `at` in its pad `zone`, or back at the pad's center. */
function place(part: HTMLElement, at: Point | undefined, zone: Box): void {
  part.style.left = at === undefined ? "" : `${Math.round(at.x - zone.left)}px`;
  part.style.top = at === undefined ? "" : `${Math.round(at.y - zone.top)}px`;
}

/** The page's touch controls, `#touch`: the stick's pad takes its pointer, and shows the stick
 *  where the thumb is. */
export function mountTouchControls(params: TouchParams = TOUCH_DEFAULTS): TouchControls {
  const stick = element("stick");
  const [ring, knob] = [element("stick-ring"), element("stick-knob")];
  for (const [part, radius] of [[ring, params.follow], [knob, params.deadZone]] as const) part.style.width = part.style.height = `${2 * radius}px`;
  const controls: TouchControls = new TouchControls(() => stick.getBoundingClientRect(), params, () => {
    const zone = stick.getBoundingClientRect();
    place(ring, controls.stickAt?.origin, zone);
    place(knob, controls.stickAt?.at, zone);
  });
  listenTouch(controls, element("touch"));
  return controls;
}

/** The Controls panel's setting: the touch controls on, off, or mirrored for the left hand. */
export const TOUCH_SETTINGS = ["on", "off", "mirrored"] as const;
export type TouchSetting = (typeof TOUCH_SETTINGS)[number];

const SETTING_KEY = "jiro-ikusu.touch";

const isTouchSetting = (value: unknown): value is TouchSetting => TOUCH_SETTINGS.some((setting) => setting === value);

/** The stored setting, or on when storage is missing, unreadable or invalid. */
export function loadTouchSetting(storage: Storage | undefined): TouchSetting {
  return load(storage, SETTING_KEY, isTouchSetting, () => "on");
}

/** Stores the setting; returns false when storage is missing or refuses. */
export function saveTouchSetting(storage: Storage | undefined, setting: TouchSetting): boolean {
  return save(storage, SETTING_KEY, setting);
}

/** Shows `#touch` as `setting` asks, and checks its radio button among `input[name="touch"]`. */
export function showTouchSetting(setting: TouchSetting): void {
  const touch = element("touch");
  touch.hidden = setting === "off";
  touch.classList.toggle("mirrored", setting === "mirrored");
  for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="touch"]')) radio.checked = radio.value === setting;
}
