(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.ReplayArchive = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var MEDIA_EXT = /\.(jpe?g|png|webp|gif|heic|heif|mp4|mov|m4v|m4a)$/i;
  var VIDEO_EXT = /\.(mp4|mov|m4v)$/i;
  var SKIP_PATH = /(^|\/)(messages|message_requests|inbox|logged_information|device_information|security_and_login_information|ads_and_businesses|apps_and_websites_off_of_instagram)(\/|$)/i;
  var STORY_PATH = /stor(y|ies)/i;
  var REEL_PATH = /reel/i;
  var MAX_ITEMS = 400;

  function normalizePath(path) {
    return String(path || "").replace(/\\/g, "/").replace(/^\.\//, "");
  }

  function isSkippedPath(path) {
    return SKIP_PATH.test(normalizePath(path));
  }

  function looksLikeMediaPath(path) {
    var p = normalizePath(path);
    if (!p || isSkippedPath(p)) return false;
    if (MEDIA_EXT.test(p)) return true;
    return /(^|\/)(media|photos|videos|posts|stories|reels|profile_photos)(\/|$)/i.test(p);
  }

  function kindFor(path, title) {
    var hay = (path + " " + (title || "")).toLowerCase();
    if (VIDEO_EXT.test(path) || /video/.test(hay)) return "video";
    if (STORY_PATH.test(hay)) return "story";
    if (REEL_PATH.test(hay)) return "reel";
    return "photo";
  }

  function asTimestamp(value) {
    if (value == null || value === "") return null;
    if (typeof value === "number" && isFinite(value)) {
      return value > 1e12 ? Math.floor(value / 1000) : Math.floor(value);
    }
    if (typeof value === "string") {
      if (/^\d+$/.test(value)) return asTimestamp(Number(value));
      var parsed = Date.parse(value);
      if (!isNaN(parsed)) return Math.floor(parsed / 1000);
    }
    return null;
  }

  function captionFrom(node) {
    if (!node || typeof node !== "object") return "";
    var direct = node.title || node.caption || node.text || "";
    if (typeof direct === "string" && direct.trim()) return direct.trim();
    var map = node.string_map_data;
    if (map && typeof map === "object") {
      var caption = map.Caption || map.caption || map.Title;
      if (caption && typeof caption.value === "string") return caption.value.trim();
    }
    return "";
  }

  function timestampFrom(node) {
    if (!node || typeof node !== "object") return null;
    var direct = asTimestamp(
      node.creation_timestamp ||
        node.taken_at ||
        node.taken_at_timestamp ||
        node.timestamp
    );
    if (direct) return direct;
    var map = node.string_map_data;
    if (map && typeof map === "object") {
      var stamp = map["Creation Time"] || map["Taken At"] || map.Time;
      if (stamp) return asTimestamp(stamp.timestamp || stamp.value);
    }
    return null;
  }

  function pushItem(items, seen, spec) {
    var uri = normalizePath(spec.uri);
    if (!uri || !looksLikeMediaPath(uri)) return;
    var key = uri.toLowerCase();
    if (seen[key]) return;
    seen[key] = true;
    items.push({
      uri: uri,
      timestamp: spec.timestamp || null,
      title: spec.title || "",
      kind: kindFor(uri, spec.title),
      sourcePath: spec.sourcePath || "",
    });
  }

  function walk(node, items, seen, inherited, sourcePath) {
    if (!node || items.length >= MAX_ITEMS) return;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) {
        walk(node[i], items, seen, inherited, sourcePath);
      }
      return;
    }
    if (typeof node !== "object") return;

    var title = captionFrom(node) || inherited.title || "";
    var timestamp = timestampFrom(node) || inherited.timestamp || null;
    var next = { title: title, timestamp: timestamp };

    var uri = node.uri || node.path || node.media_path;
    if (typeof uri === "string") {
      pushItem(items, seen, {
        uri: uri,
        timestamp: timestamp,
        title: title,
        sourcePath: sourcePath,
      });
    }

    for (var key in node) {
      if (!Object.prototype.hasOwnProperty.call(node, key)) continue;
      if (key === "uri" || key === "path" || key === "media_path") continue;
      var value = node[key];
      if (value && typeof value === "object") {
        walk(value, items, seen, next, sourcePath);
      }
    }
  }

  function profileNameFrom(node) {
    if (!node || typeof node !== "object") return null;
    if (typeof node.username === "string" && node.username) return node.username;
    if (typeof node.name === "string" && node.name) return node.name;
    var map = node.string_map_data;
    if (map && map.Username && typeof map.Username.value === "string") {
      return map.Username.value;
    }
    if (Array.isArray(node.profile_user) && node.profile_user[0]) {
      return profileNameFrom(node.profile_user[0]);
    }
    return null;
  }

  function parseJsonDocuments(docs) {
    var items = [];
    var seen = {};
    var profileName = null;
    var skippedMessages = false;
    var parsedFiles = 0;

    (docs || []).forEach(function (doc) {
      var path = normalizePath(doc.path);
      if (isSkippedPath(path)) {
        skippedMessages = skippedMessages || /message/i.test(path);
        return;
      }
      if (!doc.json) return;
      parsedFiles += 1;
      if (!profileName) profileName = profileNameFrom(doc.json);
      walk(doc.json, items, seen, { title: "", timestamp: null }, path);
    });

    items.sort(function (a, b) {
      return (b.timestamp || 0) - (a.timestamp || 0);
    });

    var photos = 0;
    var videos = 0;
    var stories = 0;
    items.forEach(function (item) {
      if (item.kind === "video") videos += 1;
      else if (item.kind === "story") stories += 1;
      else photos += 1;
    });

    var timestamps = items.map(function (item) { return item.timestamp; }).filter(Boolean);
    var oldest = timestamps.length ? Math.min.apply(null, timestamps) : null;
    var newest = timestamps.length ? Math.max.apply(null, timestamps) : null;

    return {
      items: items.slice(0, MAX_ITEMS),
      truncated: items.length > MAX_ITEMS,
      profileName: profileName,
      skippedMessages: skippedMessages,
      parsedFiles: parsedFiles,
      counts: { photos: photos, videos: videos, stories: stories, total: Math.min(items.length, MAX_ITEMS) },
      range: { oldest: oldest, newest: newest },
    };
  }

  function collectFromFileMap(files) {
    var docs = [];
    (files || []).forEach(function (file) {
      var path = normalizePath(file.path);
      if (!/\.json$/i.test(path)) return;
      if (isSkippedPath(path)) {
        docs.push({ path: path, json: null });
        return;
      }
      var json = file.json;
      if (!json && typeof file.text === "string") {
        try {
          json = JSON.parse(file.text);
        } catch (err) {
          json = null;
        }
      }
      if (json) docs.push({ path: path, json: json });
    });
    return parseJsonDocuments(docs);
  }

  return {
    MAX_ITEMS: MAX_ITEMS,
    isSkippedPath: isSkippedPath,
    looksLikeMediaPath: looksLikeMediaPath,
    parseJsonDocuments: parseJsonDocuments,
    collectFromFileMap: collectFromFileMap,
    kindFor: kindFor,
  };
});
