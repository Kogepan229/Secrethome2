import assert from "node:assert/strict";
import { test } from "node:test";
import { uploadImageContentSchema } from "../src/features/room/image/schema";

const image = new File(["image"], "image.png", { type: "image/png" });
const metadata = { roomId: "room", title: "Image" };

test("image upload accepts both a single-file payload and an array", () => {
  assert.deepEqual(uploadImageContentSchema.parse({ ...metadata, images: image }).images, [image]);
  assert.deepEqual(uploadImageContentSchema.parse({ ...metadata, images: [image, image] }).images, [image, image]);
  assert.equal(uploadImageContentSchema.safeParse({ ...metadata, images: [] }).success, false);
  assert.equal(
    uploadImageContentSchema.safeParse({ ...metadata, images: new File(["x"], "x.txt", { type: "text/plain" }) }).success,
    false,
  );
});
