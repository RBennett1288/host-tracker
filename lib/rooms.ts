// How each room should look, for the cleaner. The host fills it in, room by room.

export type Room = { id: string; title: string; body: string; photos: string[]; ask_photo: boolean };
export const ROOM_PHOTOS = 4;
export const MAX_ROOMS = 25;
/** What the close-out form and the database both allow. */
export const MAX_EXTRA = 10;

export const ROOM_IDEAS = [
  { title: "Main bedroom", body: "Four pillows, standing up at the back\nThrow folded across the end of the bed\nBlinds halfway" },
  { title: "Second bedroom", body: "Beds made the same way as the photo\nSpare blanket in the wardrobe" },
  { title: "Bathroom", body: "One bath towel and one face washer for each guest\nNew soap out\nToilet lid down" },
  { title: "Kitchen", body: "Benches clear apart from the kettle and toaster\nWelcome basket on the bench\nFresh tea towel on the oven door" },
  { title: "Living room", body: "Cushions as in the photo\nRemotes on the coffee table" },
  { title: "Dining", body: "Chairs pushed in\nTable set as in the photo" },
  { title: "Laundry", body: "Lint filter empty\nBench clear" },
  { title: "Outside", body: "Chairs pushed in\nBBQ clean with the cover on" },
];

/** Rooms still waiting on a photo before the report can go. */
export const missingPhotos = (rooms: Room[], photos: { room: string | null }[]) =>
  rooms.filter((r) => r.ask_photo && !photos.some((p) => p.room === r.id));
