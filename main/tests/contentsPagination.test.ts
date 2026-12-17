import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PageSelector } from "../src/features/room/common/components/PageSelector";
import { getCurrentPageIndex, getSpecifiedTags } from "../src/features/room/common/utils/contents";

test("page numbers must be positive safe integers", () => {
  assert.equal(getCurrentPageIndex({ page: "2" }), 2);
  for (const page of [undefined, "0", "-1", "1.1", "Infinity", "2e2", "9007199254740992", ["2", "3"]]) {
    assert.equal(getCurrentPageIndex({ page }), 1);
  }
});

test("pagination keeps all distinct tag filters on every page", () => {
  const tagIds = getSpecifiedTags({ tags: ["first tag", "second&tag", "first tag", ""] });
  assert.deepEqual(tagIds, ["first tag", "second&tag"]);

  const markup = renderToStaticMarkup(
    createElement(PageSelector, {
      tagIds,
      baseURL: "/room/contents",
      currentPageIndex: 2,
      totalPageNum: 3,
    }),
  );
  assert.ok(markup.includes('href="/room/contents?tags=first+tag&amp;tags=second%26tag"'));
  assert.ok(markup.includes('href="/room/contents?tags=first+tag&amp;tags=second%26tag&amp;page=3"'));
  assert.equal((markup.match(/aria-current="page"/g) ?? []).length, 1);
});
