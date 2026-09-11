const assert = require("assert");
const parser = require("./assets/archive-parser.js");

const posts = [
  {
    media: [
      {
        uri: "media/posts/201801/new-year.jpg",
        creation_timestamp: 1514764800,
        title: "Happy new year",
      },
    ],
  },
  {
    title: "Beach day",
    creation_timestamp: 1625097600,
    media: [{ uri: "media/posts/202107/beach.jpg" }],
  },
];

const stories = {
  ig_stories: [
    {
      uri: "media/stories/202107/story1.jpg",
      creation_timestamp: 1625184000,
      title: "",
    },
  ],
};

const messages = {
  messages: [
    {
      uri: "messages/inbox/secret.jpg",
      creation_timestamp: 1700000000,
      title: "should not appear",
    },
  ],
};

const legacy = {
  photos: [
    {
      path: "photos/2014/old.png",
      taken_at: "2014-06-01T12:00:00Z",
      caption: "Old camera roll",
    },
  ],
  videos: [{ uri: "videos/clip.mp4", creation_timestamp: 1600000000 }],
};

const profile = {
  profile_user: [{ string_map_data: { Username: { value: "alex" } } }],
};

const result = parser.collectFromFileMap([
  { path: "your_instagram_activity/media/posts_1.json", json: posts },
  { path: "your_instagram_activity/media/stories.json", json: stories },
  { path: "messages/inbox/secret.json", json: messages },
  { path: "content/media.json", json: legacy },
  { path: "personal_information/personal_information.json", json: profile },
]);

assert.strictEqual(result.profileName, "alex");
assert.strictEqual(result.skippedMessages, true);
assert.ok(result.items.some((item) => item.uri.endsWith("beach.jpg")));
assert.ok(result.items.some((item) => item.uri.endsWith("new-year.jpg")));
assert.ok(result.items.some((item) => item.uri.endsWith("story1.jpg")));
assert.ok(result.items.some((item) => item.uri.endsWith("old.png")));
assert.ok(result.items.some((item) => item.kind === "video"));
assert.ok(!result.items.some((item) => /secret/.test(item.uri)));

const beach = result.items.find((item) => item.uri.endsWith("beach.jpg"));
assert.strictEqual(beach.title, "Beach day");
assert.strictEqual(beach.timestamp, 1625097600);

const old = result.items.find((item) => item.uri.endsWith("old.png"));
assert.strictEqual(old.title, "Old camera roll");

assert.ok(result.items[0].timestamp >= result.items[result.items.length - 1].timestamp);
assert.ok(parser.isSkippedPath("your_instagram_activity/messages/inbox.json"));
assert.ok(!parser.looksLikeMediaPath("messages/inbox/pic.jpg"));

console.log("archive parser ok", result.counts);
