(function () {
  "use strict";

  var APP_STORE = "https://apps.apple.com/app/id6755855126";
  var MAX_ZIP_BYTES = 400 * 1024 * 1024;
  var DISPLAY_LIMIT = 80;
  var objectUrls = [];

  var drop = document.getElementById("drop");
  var fileInput = document.getElementById("file");
  var statusEl = document.getElementById("status");
  var results = document.getElementById("results");
  var stats = document.getElementById("stats");
  var grid = document.getElementById("grid");
  var empty = document.getElementById("empty");
  var cta = document.getElementById("preview-cta");

  function setStatus(message, kind) {
    statusEl.hidden = !message;
    statusEl.textContent = message || "";
    statusEl.className = "status" + (kind ? " status-" + kind : "");
  }

  function revokeUrls() {
    objectUrls.forEach(function (url) {
      URL.revokeObjectURL(url);
    });
    objectUrls = [];
  }

  function formatDate(ts) {
    if (!ts) return "";
    try {
      return new Date(ts * 1000).toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
    } catch (err) {
      return "";
    }
  }

  function findZipEntry(zip, uri) {
    var target = String(uri || "").replace(/\\/g, "/").replace(/^\.\//, "");
    if (!target) return null;
    if (zip.files[target] && !zip.files[target].dir) return zip.files[target];
    var names = Object.keys(zip.files);
    for (var i = 0; i < names.length; i++) {
      var name = names[i].replace(/\\/g, "/");
      var file = zip.files[names[i]];
      if (file.dir) continue;
      if (name === target || name.endsWith("/" + target)) return file;
    }
    return null;
  }

  function jsonDocsFromZip(zip) {
    var docs = [];
    var names = Object.keys(zip.files);
    names.forEach(function (name) {
      var file = zip.files[name];
      if (file.dir || !/\.json$/i.test(name)) return;
      docs.push({ path: name, file: file });
    });
    return docs;
  }

  function renderStats(archive, fileName, skippedCount) {
    var range = "";
    if (archive.range.oldest && archive.range.newest) {
      range = formatDate(archive.range.oldest) + " – " + formatDate(archive.range.newest);
    }
    var bits = [];
    if (archive.profileName) bits.push("@" + archive.profileName);
    bits.push(archive.counts.total + " memories found");
    if (archive.counts.videos) bits.push(archive.counts.videos + " videos");
    if (archive.counts.stories) bits.push(archive.counts.stories + " stories");
    if (range) bits.push(range);
    if (archive.skippedMessages) bits.push("Messages were skipped on purpose");
    if (skippedCount) bits.push(skippedCount + " files could not be opened from the ZIP");
    stats.innerHTML =
      "<p class=\"stats-file\">" + escapeHtml(fileName) + "</p>" +
      "<p>" + bits.map(escapeHtml).join(" · ") + "</p>";
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function card(item, url) {
    var el = document.createElement("article");
    el.className = "memory-card";
    var media;
    if (item.kind === "video" && url) {
      media = document.createElement("video");
      media.src = url;
      media.controls = true;
      media.preload = "metadata";
      media.setAttribute("playsinline", "");
    } else if (url) {
      media = document.createElement("img");
      media.src = url;
      media.alt = item.title || "Archived photo";
      media.loading = "lazy";
    } else {
      media = document.createElement("div");
      media.className = "memory-missing";
      media.textContent = "In ZIP metadata, not previewed";
    }
    var meta = document.createElement("div");
    meta.className = "memory-meta";
    var kind = document.createElement("span");
    kind.className = "memory-kind";
    kind.textContent = item.kind;
    var when = document.createElement("time");
    when.textContent = formatDate(item.timestamp) || "Undated";
    var title = document.createElement("p");
    title.textContent = item.title || "No caption";
    meta.appendChild(kind);
    meta.appendChild(when);
    meta.appendChild(title);
    el.appendChild(media);
    el.appendChild(meta);
    return el;
  }

  function isMobile() {
    return window.matchMedia("(max-width: 720px)").matches;
  }

  async function loadMedia(zip, items) {
    var missing = 0;
    var fragment = document.createDocumentFragment();
    var slice = items.slice(0, DISPLAY_LIMIT);
    for (var i = 0; i < slice.length; i++) {
      var item = slice[i];
      var entry = findZipEntry(zip, item.uri);
      var url = null;
      if (entry) {
        try {
          var blob = await entry.async("blob");
          url = URL.createObjectURL(blob);
          objectUrls.push(url);
        } catch (err) {
          missing += 1;
        }
      } else {
        missing += 1;
      }
      fragment.appendChild(card(item, url));
    }
    grid.innerHTML = "";
    grid.appendChild(fragment);
    return missing;
  }

  async function handleFile(file) {
    revokeUrls();
    grid.innerHTML = "";
    results.hidden = true;
    empty.hidden = true;
    cta.hidden = true;

    if (!file) return;
    if (!/\.zip$/i.test(file.name) && file.type !== "application/zip") {
      setStatus("Please choose the ZIP Instagram emailed you.", "error");
      return;
    }
    if (file.size > MAX_ZIP_BYTES) {
      setStatus(
        "This ZIP is larger than 400 MB. Open it in the iPhone app instead — Replay was built for full archives.",
        "error"
      );
      cta.hidden = false;
      return;
    }
    if (isMobile() && file.size > 80 * 1024 * 1024) {
      setStatus(
        "Large archives are slow in mobile Safari. The iPhone app reads the same ZIP offline, with search and a full timeline.",
        "warn"
      );
    } else {
      setStatus("Opening ZIP in this browser. Nothing is uploaded.", "info");
    }

    try {
      var zip = await JSZip.loadAsync(file);
      var jsonFiles = jsonDocsFromZip(zip);
      var parsedDocs = [];
      for (var i = 0; i < jsonFiles.length; i++) {
        var spec = jsonFiles[i];
        if (ReplayArchive.isSkippedPath(spec.path)) {
          parsedDocs.push({ path: spec.path, json: null });
          continue;
        }
        try {
          var text = await spec.file.async("string");
          parsedDocs.push({ path: spec.path, json: JSON.parse(text) });
        } catch (err) {
          // Skip unreadable JSON files; the archive can still preview media lists.
        }
      }
      var archive = ReplayArchive.parseJsonDocuments(parsedDocs);
      if (!archive.items.length) {
        empty.hidden = false;
        results.hidden = false;
        cta.hidden = false;
        setStatus("ZIP opened, but no posts or stories were found. Use JSON format, not HTML, when you export.", "warn");
        return;
      }
      var missing = await loadMedia(zip, archive.items);
      renderStats(archive, file.name, missing);
      results.hidden = false;
      cta.hidden = false;
      var extra = archive.truncated || archive.items.length > DISPLAY_LIMIT
        ? " Showing the newest " + Math.min(DISPLAY_LIMIT, archive.items.length) + " here."
        : "";
      setStatus("Preview stays on this device." + extra + " The iPhone app keeps the full timeline searchable offline.", "ok");
    } catch (err) {
      setStatus("Could not read that ZIP. Re-download the archive from Instagram and try again, or open it in Replay on iPhone.", "error");
      cta.hidden = false;
    }
  }

  drop.addEventListener("click", function () {
    fileInput.click();
  });
  drop.addEventListener("keydown", function (event) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      fileInput.click();
    }
  });
  ["dragenter", "dragover"].forEach(function (name) {
    drop.addEventListener(name, function (event) {
      event.preventDefault();
      drop.classList.add("is-hover");
    });
  });
  ["dragleave", "drop"].forEach(function (name) {
    drop.addEventListener(name, function (event) {
      event.preventDefault();
      drop.classList.remove("is-hover");
    });
  });
  drop.addEventListener("drop", function (event) {
    var file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    handleFile(file);
  });
  fileInput.addEventListener("change", function () {
    handleFile(fileInput.files && fileInput.files[0]);
  });

  document.querySelectorAll("[data-app-store]").forEach(function (link) {
    link.href = APP_STORE;
  });
})();
