const MEDIA = document.body.dataset.media;
const OTHER_MEDIA = MEDIA === "video" ? "audio" : "video";
const CSV_URL = document.body.dataset.csv;
const LS_KEY = "sel_" + MEDIA;
const LS_OTHER_KEY = "sel_" + OTHER_MEDIA;
const recordingLabel = MEDIA === "video" ? "recording" : "audio";
let rows = [];
function loadSelections(key) {
    try {
        const raw = localStorage.getItem(key);
        if (!raw)
            return new Map();
        return new Map(JSON.parse(raw));
    }
    catch (e) {
        return new Map();
    }
}
function saveSelections(key, map) { try {
    localStorage.setItem(key, JSON.stringify([...map.entries()]));
}
catch (e) { } }
function otherSelections() { return loadSelections(LS_OTHER_KEY); }
const selected = loadSelections(LS_KEY); // id -> {title, location, date, master, link, giftable}
const openTitles = new Set();
const openGroups = new Set();
// Split longer show lists by year, then by month for very large lists.
const YEAR_SPLIT_AT = 20;
const MONTH_SPLIT_AT = 100;
// The gift limit applies to the combined audio and video request.
const GIFT_LIMIT = 2;
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const chevronIcon = '<svg width="14" height="14" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M7 4L12 9L7 14" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const openItems = new Set();
const state = { search: "", letter: "ALL", format: "", location: "", master: "", giftable: false, encora: "", year: "", size: "", recent: false, selectedOnly: false };
function field(row, name) {
    return String(row[name] ?? "").trim();
}
const get = {
    title: row => field(row, "Title"),
    cast: row => field(row, "Cast"),
    date: row => field(row, "Date"),
    dateAdded: row => field(row, "Date Added"),
    master: row => field(row, "Master"),
    link: row => field(row, "Link"),
    location: row => field(row, "Location"),
    format: row => field(row, "Format"),
    size: row => field(row, "Size"),
    giftable: row => field(row, "Giftable"),
    notes: row => field(row, "Notes"),
    image: row => field(row, "Image")
};
const getImages = r => get.image(r).split(/[\n,]+/).map(s => s.trim())
    .filter(s => /^https?:\/\//i.test(s) || /\.(jpe?g|png|gif|webp|avif|svg)(\?.*)?$/i.test(s));
const firstImage = r => getImages(r)[0] || "";
const isGift = r => /^(yes|y|true|1)$/i.test(get.giftable(r));
function recordingId(r) { return [get.title(r), get.location(r), get.date(r), get.master(r), get.link(r)].join(" ¦ "); }
function loadCollection() {
    Papa.parse(CSV_URL, { download: true, header: true, transformHeader: header => header.trim(), skipEmptyLines: true, complete: res => {
            if (!res.meta?.fields?.includes("Title"))
                return showLoadError();
            rows = res.data.filter(r => get.title(r));
            buildFilters();
            render();
            updateTray();
        }, error: showLoadError });
}
function showLoadError() {
    document.getElementById("resultCount").textContent = "Unable to load the collection.";
    document.getElementById("list").textContent = "Please refresh the page to try again.";
}
function filterValue(value) {
    return value.trim().toLowerCase();
}
function getUniqueValues(getter) {
    // Keep the spelling from the first matching spreadsheet entry.
    const values = new Map();
    rows.forEach(row => {
        const value = getter(row);
        const key = filterValue(value);
        if (key && !values.has(key)) {
            values.set(key, value);
        }
    });
    return [...values.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}
function isOnEncora(row) {
    const link = get.link(row);
    if (!link) return false;
    try {
        const url = new URL(link);
        const host = url.hostname.toLowerCase();
        return (url.protocol === "https:" || url.protocol === "http:") &&
            (host === "encora.it" || host.endsWith(".encora.it"));
    } catch {
        return false;
    }
}
// Date Added is a calendar date, not the date of the recording.
function isRecentlyAdded(row, today = new Date()) {
    const value = get.dateAdded(row);
    const iso = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    const local = value.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
    const written = value.match(/^(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})$/i);
    let year, month, day;
    if (iso) {
        [, year, month, day] = iso.map(Number);
    } else if (local) {
        [, day, month, year] = local.map(Number);
    } else if (written) {
        day = Number(written[1]);
        year = Number(written[3]);
        const name = written[2].toLowerCase();
        month = MONTH_NAMES.findIndex(m => {
            const fullName = m.toLowerCase();
            return name === fullName || name === fullName.slice(0, 3) ||
                (fullName === "september" && name === "sept");
        }) + 1;
    } else {
        return false;
    }
    const added = new Date(Date.UTC(year, month - 1, day));
    if (added.getUTCFullYear() !== year || added.getUTCMonth() !== month - 1 || added.getUTCDate() !== day)
        return false;
    const age = (Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - added.getTime()) / 86400000;
    return age >= 0 && age < 30;
}
const sizeRanges = ["Under 1 GB", "1 to under 5 GB", "5 to under 10 GB", "10 GB and over", "Unknown / other"];
function sizeInGB(value) {
    const match = value.trim().match(/^(\d+(?:\.\d+)?)\s*(B|KB|MB|GB|TB|KiB|MiB|GiB|TiB)$/i);
    if (!match) return null;
    const number = Number(match[1]);
    const units = { b: 1, kb: 1000, mb: 1000000, gb: 1000000000, tb: 1000000000000,
        kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 };
    return number * units[match[2].toLowerCase()] / 1000000000;
}
function sizeRange(row) {
    const size = sizeInGB(get.size(row));
    if (size === null) return sizeRanges[4];
    if (size < 1) return sizeRanges[0];
    if (size < 5) return sizeRanges[1];
    if (size < 10) return sizeRanges[2];
    return sizeRanges[3];
}
function displaySize(value) {
    const match = value.match(/^(\d+(?:\.\d+)?)\s*(B|KB|MB|GB|TB|KiB|MiB|GiB|TiB)$/i);
    if (!match) return value;
    const unit = match[2].length === 3 ? match[2][0].toUpperCase() + "iB" : match[2].toUpperCase();
    return match[1] + " " + unit;
}
function buildFilters() {
    const wrap = document.getElementById("filters");
    wrap.innerHTML = "";
    const add = (label, key, opts) => {
        if (!opts.length)
            return;
        const f = document.createElement("label");
        f.className = "field";
        f.textContent = label;
        const s = document.createElement("select");
        s.innerHTML = `<option value="">All</option>` + opts.map(o => `<option>${escapeHTML(o)}</option>`).join("");
        s.value = state[key];
        s.onchange = () => { state[key] = s.value; render(); };
        f.appendChild(s);
        wrap.appendChild(f);
    };
    add("Format", "format", getUniqueValues(get.format));
    add("Location", "location", getUniqueValues(get.location));
    add("Master", "master", getUniqueValues(get.master));
    add("Encora status", "encora", ["On Encora", "Not on Encora"]);
    const years = getUniqueValues(row => String(dateParts(row).year || ""));
    add("Recording year", "year", years.reverse());
    add("File size", "size", sizeRanges);
    const addCheckbox = (label, key) => {
        const field = document.createElement("label");
        field.className = "field check";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = state[key];
        checkbox.onchange = () => {
            state[key] = checkbox.checked;
            if (key === "selectedOnly" && checkbox.checked) state.letter = "ALL";
            render();
        };
        field.append(checkbox, document.createTextNode(label));
        wrap.appendChild(field);
    };
    if (rows.some(isGift)) addCheckbox("Giftable only", "giftable");
    addCheckbox("Recently added (30 days)", "recent");
    addCheckbox("Selected recordings only", "selectedOnly");
    const clearButton = document.createElement("button");
    clearButton.className = "clear";
    clearButton.textContent = "Clear all";
    clearButton.onclick = clearFilters;
    wrap.appendChild(clearButton);
}
function clearFilters() {
    Object.assign(state, { format: "", location: "", master: "", giftable: false, encora: "", year: "", size: "", recent: false, selectedOnly: false, letter: "ALL" });
    buildFilters();
    document.getElementById("search").value = "";
    state.search = "";
    render();
}
function matches(r) {
    const q = state.search;
    if (q) {
        const searchableText = [get.title(r), get.cast(r), get.location(r), get.master(r), get.notes(r),
            get.date(r), get.format(r), get.size(r), displaySize(get.size(r)),
            isGift(r) ? "Giftable" : "", isOnEncora(r) ? "On Encora" : "Not on Encora",
            isRecentlyAdded(r) ? "New Recently added" : ""].join(" ").toLowerCase();
        if (q === "on encora" && !isOnEncora(r)) return false;
        if (q === "not on encora" && isOnEncora(r)) return false;
        if (q === "recently added" && !isRecentlyAdded(r)) return false;
        if (!searchableText.includes(q))
            return false;
    }
    if (state.format && filterValue(get.format(r)) !== filterValue(state.format))
        return false;
    if (state.location && filterValue(get.location(r)) !== filterValue(state.location))
        return false;
    if (state.master && filterValue(get.master(r)) !== filterValue(state.master))
        return false;
    if (state.giftable && !isGift(r))
        return false;
    if (state.encora === "On Encora" && !isOnEncora(r))
        return false;
    if (state.encora === "Not on Encora" && isOnEncora(r))
        return false;
    if (state.year && String(dateParts(r).year) !== state.year)
        return false;
    if (state.size && sizeRange(r) !== state.size)
        return false;
    if (state.recent && !isRecentlyAdded(r))
        return false;
    if (state.selectedOnly && !selected.has(recordingId(r)))
        return false;
    return true;
}
// Ignore the leading article when sorting, but keep it in the displayed title.
function sortTitle(title) {
    return title.trim().replace(/^The\s+/i, "");
}
function compareTitles(first, second) {
    return sortTitle(first).localeCompare(sortTitle(second), undefined, { sensitivity: "base" });
}
function groupKey(title) {
    const c = (sortTitle(title)[0] || "#").toUpperCase();
    return c >= "A" && c <= "Z" ? c : "#";
}
function render() {
    const matched = rows.filter(matches);
    if (state.letter !== "ALL" && !matched.some(row => groupKey(get.title(row)) === state.letter))
        state.letter = "ALL";
    renderAlpha(matched);
    const visible = matched.filter(r => state.letter === "ALL" || groupKey(get.title(r)) === state.letter);
    const list = document.getElementById("list");
    list.innerHTML = "";
    document.getElementById("resultCount").textContent =
        `${matched.length} ${recordingLabel}${matched.length !== 1 ? "s" : ""}` +
            (state.letter !== "ALL" ? ` · showing ${state.letter}` : "") +
            ` · ${new Set(matched.map(r => get.title(r))).size} titles`;
    if (!visible.length) {
        list.innerHTML = `<div class="empty">No ${recordingLabel}s match your search or filters.<br>Try clearing a filter.</div>`;
        updateFilterCount();
        return;
    }
    const byLetter = {};
    visible.forEach(r => {
        const L = groupKey(get.title(r));
        (byLetter[L] ??= {});
        (byLetter[L][get.title(r)] ??= []).push(r);
    });
    Object.keys(byLetter).sort().forEach(L => {
        if (state.letter === "ALL") {
            const h = document.createElement("div");
            h.className = "letter-head";
            h.textContent = L;
            h.id = "L-" + L;
            list.appendChild(h);
        }
        Object.keys(byLetter[L]).sort(compareTitles).forEach(title => {
            list.appendChild(renderTitle(title, byLetter[L][title]));
        });
    });
    updateFilterCount();
}
function renderTitle(title, entries) {
    const frag = document.createDocumentFragment();
    const btn = document.createElement("button");
    btn.className = "title-btn";
    btn.type = "button";
    const expanded = state.selectedOnly || openTitles.has(title);
    btn.setAttribute("aria-expanded", String(expanded));
    const poster = entries.map(firstImage).find(Boolean) || "";
    const posterHtml = poster
        ? `<img class="title-thumb" src="${escapeHTML(poster)}" alt="" loading="lazy" onerror="this.remove()">`
        : "";
    btn.innerHTML = `${posterHtml}<span class="title-name">${escapeHTML(title)}</span><span class="vcount">${entries.length}</span><span class="chev"><svg width="14" height="14" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M7 4L12 9L7 14" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;
    const box = document.createElement("div");
    box.className = "title-box" + (expanded ? " open" : "");
    btn.onclick = () => {
        const open = box.classList.toggle("open");
        btn.setAttribute("aria-expanded", open ? "true" : "false");
        open ? openTitles.add(title) : openTitles.delete(title);
    };
    fillTitleBox(box, title, entries);
    frag.append(btn, box);
    return frag;
}
function dateParts(r) {
    const d = get.date(r);
    const y = d.match(/\b(19|20)\d{2}\b/);
    const m = MONTH_NAMES.findIndex(n => new RegExp("\\b" + n.slice(0, 3), "i").test(d));
    const dd = d.match(/^\s*(\d{1,2})\b/);
    return { year: y ? Number(y[0]) : 0, month: m, day: dd ? Number(dd[1]) : 0 };
}
function oldestFirst(a, b) { return (a <= 0) - (b <= 0) || a - b; }
function filtersActive() { return !!(state.search || state.format || state.location || state.master || state.giftable || state.encora || state.year || state.size || state.recent || state.selectedOnly); }
function makeGroup(key, label, count, fill) {
    const open = filtersActive() || openGroups.has(key);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "group-btn";
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    btn.innerHTML = `<span>${escapeHTML(label)}</span><span class="gcount">${count}</span><span class="chev">${chevronIcon}</span>`;
    const body = document.createElement("div");
    body.className = "group-box" + (open ? " open" : "");
    btn.onclick = () => {
        const nowOpen = body.classList.toggle("open");
        btn.setAttribute("aria-expanded", nowOpen ? "true" : "false");
        nowOpen ? openGroups.add(key) : openGroups.delete(key);
    };
    fill(body);
    const frag = document.createDocumentFragment();
    frag.append(btn, body);
    return frag;
}
function fillTitleBox(box, title, entries) {
    if (entries.length < YEAR_SPLIT_AT) {
        entries.forEach(r => box.appendChild(renderItem(r)));
        return;
    }
    const byYear = new Map();
    entries.forEach(r => {
        const p = dateParts(r);
        if (!byYear.has(p.year))
            byYear.set(p.year, []);
        byYear.get(p.year).push({ r, month: p.month, day: p.day });
    });
    const splitMonths = entries.length >= MONTH_SPLIT_AT;
    [...byYear.keys()].sort(oldestFirst).forEach(year => {
        const items = byYear.get(year).sort((a, b) => oldestFirst(a.month + 1, b.month + 1) || oldestFirst(a.day, b.day));
        const yearLabel = year ? String(year) : "Undated";
        box.appendChild(makeGroup(title + "|" + year, yearLabel, items.length, yearBody => {
            if (!splitMonths) {
                items.forEach(x => yearBody.appendChild(renderItem(x.r)));
                return;
            }
            const byMonth = new Map();
            items.forEach(x => {
                if (!byMonth.has(x.month))
                    byMonth.set(x.month, []);
                byMonth.get(x.month).push(x.r);
            });
            [...byMonth.keys()].sort((a, b) => oldestFirst(a + 1, b + 1)).forEach(m => {
                const list = byMonth.get(m);
                const monthLabel = m >= 0 ? MONTH_NAMES[m] : "No month";
                yearBody.appendChild(makeGroup(title + "|" + year + "|" + m, monthLabel, list.length, monthBody => {
                    list.forEach(r => monthBody.appendChild(renderItem(r)));
                }));
            });
        }));
    });
}
function renderItem(r) {
    const id = recordingId(r);
    const item = document.createElement("div");
    item.className = "item";
    const top = document.createElement("div");
    top.className = "item-top";
    const selectionCheckbox = document.createElement("input");
    selectionCheckbox.type = "checkbox";
    selectionCheckbox.setAttribute("aria-label", "Select " + [get.title(r), get.date(r), get.master(r)].filter(Boolean).join(" — "));
    selectionCheckbox.checked = selected.has(id);
    selectionCheckbox.onchange = () => {
        selectionCheckbox.checked
            ? selected.set(id, { title: get.title(r), location: get.location(r), date: get.date(r), master: get.master(r), link: get.link(r), giftable: isGift(r) })
            : selected.delete(id);
        saveSelections(LS_KEY, selected);
        updateTray();
        if (state.selectedOnly) render();
    };
    const main = document.createElement("div");
    main.className = "item-main";
    const line = document.createElement("div");
    line.className = "item-line";
    const loc = document.createElement("span");
    loc.className = "item-loc";
    loc.textContent = [get.title(r), get.master(r), get.date(r)].filter(Boolean).join(" · ") || (MEDIA === "video" ? "Recording" : "Audio");
    line.appendChild(loc);
    const badges = document.createElement("span");
    badges.className = "badges";
    if (isGift(r))
        badges.innerHTML += `<span class="badge b-gift">Giftable</span>`;
    if (!isOnEncora(r))
        badges.innerHTML += `<span class="badge b-encora">Not on Encora</span>`;
    if (isRecentlyAdded(r))
        badges.innerHTML += `<span class="badge b-new">New</span>`;
    if (badges.innerHTML)
        line.appendChild(badges);
    main.appendChild(line);
    const sub = document.createElement("div");
    sub.className = "item-sub";
    sub.textContent = [get.location(r), get.format(r), displaySize(get.size(r))].filter(Boolean).join(" · ");
    if (sub.textContent)
        main.appendChild(sub);
    const actions = document.createElement("div");
    actions.className = "item-actions";
    if (get.link(r)) {
        const a = document.createElement("a");
        a.href = get.link(r);
        a.target = "_blank";
        a.rel = "noopener";
        a.textContent = "Open link ↗";
        actions.appendChild(a);
    }
    const hasDetail = get.cast(r) || get.notes(r);
    const detail = document.createElement("div");
    detail.className = "item-detail" + (openItems.has(id) ? " open" : "");
    if (hasDetail) {
        const toggle = document.createElement("button");
        toggle.textContent = openItems.has(id) ? "Hide details" : "Cast & notes";
        toggle.onclick = () => { const o = detail.classList.toggle("open"); o ? openItems.add(id) : openItems.delete(id); toggle.textContent = o ? "Hide details" : "Cast & notes"; };
        actions.appendChild(toggle);
        if (get.cast(r))
            detail.innerHTML += `<div class="detail-block"><strong>Cast</strong>${escapeHTML(get.cast(r))}</div>`;
        if (get.notes(r))
            detail.innerHTML += `<div class="detail-block"><strong>Notes</strong>${escapeHTML(get.notes(r))}</div>`;
    }
    if (actions.children.length)
        main.appendChild(actions);
    if (hasDetail)
        main.appendChild(detail);
    top.append(selectionCheckbox, main);
    const pics = getImages(r);
    if (pics.length) {
        const thumb = document.createElement("img");
        thumb.className = "item-thumb";
        thumb.src = pics[0];
        thumb.alt = "";
        thumb.loading = "lazy";
        thumb.onerror = () => thumb.remove();
        thumb.onclick = () => openLightbox(pics, get.title(r), get.location(r));
        if (pics.length > 1) {
            const c = document.createElement("span");
            c.className = "thumb-count";
            c.textContent = pics.length;
            const wrap = document.createElement("span");
            wrap.className = "thumb-wrap";
            wrap.append(thumb, c);
            top.appendChild(wrap);
        }
        else
            top.appendChild(thumb);
    }
    item.appendChild(top);
    return item;
}
function renderAlpha(matched) {
    const present = new Set(matched.map(r => groupKey(get.title(r))));
    const letters = ["ALL", "#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
    const wrap = document.getElementById("alpha");
    wrap.innerHTML = "";
    letters.forEach(L => {
        const b = document.createElement("button");
        b.textContent = L === "ALL" ? "All" : L;
        b.className = state.letter === L ? "active" : "";
        b.setAttribute("aria-pressed", String(state.letter === L));
        if (L !== "ALL" && !present.has(L))
            b.disabled = true;
        b.onclick = () => { state.letter = L; render(); window.scrollTo({ top: 0, behavior: "smooth" }); };
        wrap.appendChild(b);
    });
}
function updateFilterCount() {
    const n = ["format", "location", "master", "encora", "year", "size", "giftable", "recent", "selectedOnly"].filter(key => state[key]).length;
    const c = document.getElementById("filterCount");
    if (n) {
        c.textContent = n;
        c.hidden = false;
    }
    else
        c.hidden = true;
}
function updateTray() {
    const n = selected.size + otherSelections().size;
    document.getElementById("trayCount").textContent = n;
    document.getElementById("tray").classList.toggle("show", n > 0);
}
function updateGiftWarn() {
    const total = selected.size + otherSelections().size;
    const needed = document.getElementById("giftCheck").checked && total > GIFT_LIMIT;
    const ack = document.getElementById("giftAck");
    document.getElementById("giftWarn").hidden = !needed;
    ack.disabled = !needed;
    if (!needed)
        ack.checked = false;
    if (needed)
        document.getElementById("giftWarnText").textContent =
            "You've ticked the gift box and selected " + total + " items. I gift up to " + GIFT_LIMIT +
                " at a time.";
}
document.getElementById("giftCheck").addEventListener("change", updateGiftWarn);
function renderSelectionList() {
    updateGiftWarn();
    const ul = document.getElementById("selList");
    ul.innerHTML = "";
    const other = otherSelections();
    const total = selected.size + other.size;
    if (!total) {
        ul.innerHTML = `<li>No items selected yet — close this and tick some boxes.</li>`;
        document.getElementById("sendBtn").disabled = true;
        return;
    }
    const addRow = (id, v, mediaLabel, onRemove) => {
        const li = document.createElement("li");
        const label = [v.title, v.master, v.date].filter(Boolean).join(" — ");
        li.innerHTML = `<span><span class="sel-tag">${escapeHTML(mediaLabel.toUpperCase())}</span>${escapeHTML(label)}</span>`;
        const removeButton = document.createElement("button");
        removeButton.className = "rm";
        removeButton.type = "button";
        removeButton.innerHTML = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3.5 3.5L12.5 12.5M12.5 3.5L3.5 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
        removeButton.setAttribute("aria-label", "Remove");
        removeButton.onclick = onRemove;
        li.appendChild(removeButton);
        ul.appendChild(li);
    };
    selected.forEach((v, id) => addRow(id, v, MEDIA, () => { selected.delete(id); saveSelections(LS_KEY, selected); renderSelectionList(); updateTray(); render(); }));
    other.forEach((v, id) => addRow(id, v, OTHER_MEDIA, () => { other.delete(id); saveSelections(LS_OTHER_KEY, other); renderSelectionList(); updateTray(); }));
    document.getElementById("sendBtn").disabled = false;
}
let sendingRequest = false;
function openModal() {
    document.getElementById("tradeForm").hidden = false;
    document.getElementById("requestHint").hidden = false;
    document.getElementById("requestSuccess").hidden = true;
    document.getElementById("sheetTitle").textContent = "Request a trade";
    renderSelectionList();
    clearFormError();
    document.getElementById("overlay").classList.add("show");
    document.getElementById("closeRequest").focus();
}
function closeModal() { if (!sendingRequest && document.getElementById("overlay").classList.contains("show")) {
    document.getElementById("overlay").classList.remove("show");
    const focusTarget = selected.size + otherSelections().size ? "openRequest" : "search";
    document.getElementById(focusTarget).focus();
} }
let lightboxImages = [], lightboxIndex = 0;
function openLightbox(images, title, location) {
    lightboxImages = images;
    lightboxIndex = 0;
    document.getElementById("lbCap").textContent = [title, location].filter(Boolean).join(" — ");
    showLightboxImage();
    const lb = document.getElementById("lightbox");
    lb.classList.add("show");
    lb.setAttribute("aria-hidden", "false");
    document.getElementById("lbPrev").style.display = images.length > 1 ? "" : "none";
    document.getElementById("lbNext").style.display = images.length > 1 ? "" : "none";
}
function showLightboxImage() { document.getElementById("lbImg").src = lightboxImages[lightboxIndex]; }
function stepLightbox(d) { lightboxIndex = (lightboxIndex + d + lightboxImages.length) % lightboxImages.length; showLightboxImage(); }
function closeLightbox() { const lb = document.getElementById("lightbox"); lb.classList.remove("show"); lb.setAttribute("aria-hidden", "true"); document.getElementById("lbImg").src = ""; }
document.getElementById("lbClose").onclick = closeLightbox;
document.getElementById("lbPrev").onclick = () => stepLightbox(-1);
document.getElementById("lbNext").onclick = () => stepLightbox(1);
document.getElementById("lightbox").addEventListener("click", e => { if (e.target.id === "lightbox")
    closeLightbox(); });
function isLightboxOpen() { return document.getElementById("lightbox").classList.contains("show"); }
document.getElementById("rulesToggle").onclick = function () {
    const open = document.getElementById("rules").classList.toggle("open");
    this.setAttribute("aria-expanded", String(open));
    this.textContent = "Trading rules " + (open ? "▴" : "▾");
};
document.querySelectorAll(".subsection-toggle").forEach(btn => {
    const content = btn.nextElementSibling;
    btn.onclick = () => {
        const open = content.classList.toggle("open");
        btn.setAttribute("aria-expanded", String(open));
        btn.textContent = btn.textContent.replace(/[▾▴]$/, "").trim() + " " + (open ? "▴" : "▾");
    };
});
document.getElementById("filterToggle").onclick = event => { const open = document.getElementById("filters").classList.toggle("open"); event.currentTarget.setAttribute("aria-expanded", String(open)); };
document.getElementById("search").addEventListener("input", e => { state.search = e.target.value.trim().toLowerCase(); render(); });
document.getElementById("openRequest").onclick = openModal;
document.getElementById("closeRequest").onclick = closeModal;
document.getElementById("overlay").addEventListener("click", e => { if (e.target.id === "overlay")
    closeModal(); });
document.addEventListener("keydown", e => {
    if (isLightboxOpen()) {
        if (e.key === "Escape")
            closeLightbox();
        else if (e.key === "ArrowLeft")
            stepLightbox(-1);
        else if (e.key === "ArrowRight")
            stepLightbox(1);
        return;
    }
    if (e.key === "Escape")
        closeModal();
});
function showFormError(msg) { const el = document.getElementById("formError"); el.textContent = msg; el.hidden = false; }
function clearFormError() { const el = document.getElementById("formError"); el.textContent = ""; el.hidden = true; }
function submissionFingerprint(gift, other) {
    const f = document.getElementById("tradeForm");
    const email = (f.email.value || "").trim().toLowerCase();
    const comments = (f.comments.value || "").trim();
    const ownIds = [...selected.keys()].map(id => MEDIA + ":" + id);
    const otherIds = [...other.keys()].map(id => OTHER_MEDIA + ":" + id);
    const ids = [...ownIds, ...otherIds].sort().join("|");
    return [email, gift ? "gift" : "trade", ids, comments].join("§");
}
const DUP_WINDOW_MS = 5 * 60 * 1000; // block an identical resend within 5 minutes
function isDuplicate(fp) {
    try {
        const r = localStorage.getItem("lastTradeSubmit");
        if (!r)
            return false;
        const last = JSON.parse(r);
        return last.fp === fp && (Date.now() - last.t) < DUP_WINDOW_MS;
    }
    catch (e) {
        return false;
    }
}
function rememberSubmit(fp) { try {
    localStorage.setItem("lastTradeSubmit", JSON.stringify({ fp, t: Date.now() }));
}
catch (e) { } }
document.getElementById("tradeForm").addEventListener("submit", async e => {
    e.preventDefault();
    if (sendingRequest) return;
    clearFormError();
    const stop = msg => { e.preventDefault(); showFormError(msg); };
    const other = otherSelections();
    if (!selected.size && !other.size)
        return stop("Please select at least one item before sending.");
    const gift = document.getElementById("giftCheck").checked;
    if (gift) {
        const notGiftable = [];
        selected.forEach(v => { if (!v.giftable)
            notGiftable.push(MEDIA.toUpperCase() + ": " + v.title); });
        other.forEach(v => { if (!v.giftable)
            notGiftable.push(OTHER_MEDIA.toUpperCase() + ": " + v.title); });
        const uniqueNonGiftable = [...new Set(notGiftable)];
        if (uniqueNonGiftable.length)
            return stop("You've ticked “asking for a gift”, but these aren't marked giftable: "
                + uniqueNonGiftable.join(", ")
                + ". Please remove them from your selection, or untick the gift box if you're trading for them.");
    }
    if (gift && selected.size + other.size > GIFT_LIMIT && !document.getElementById("giftAck").checked)
        return stop("Please tick the box under the gift option to confirm you've read the gifting limit before sending.");
    const fp = submissionFingerprint(gift, other);
    if (isDuplicate(fp))
        return stop("It looks like you just sent this exact request a moment ago. If you didn't get a confirmation, please wait a few minutes before trying again so it isn't sent twice.");
    const lineFor = (v, label) => label.toUpperCase() + " - " + [v.title, v.master, v.date, v.location, v.link].filter(Boolean).join(" — ") + (v.giftable ? " — Giftable" : "");
    const ownLines = [...selected.values()].map(v => lineFor(v, MEDIA));
    const otherLines = [...other.values()].map(v => lineFor(v, OTHER_MEDIA));
    const videoLines = MEDIA === "video" ? ownLines : otherLines;
    const audioLines = MEDIA === "video" ? otherLines : ownLines;
    document.getElementById("formTitles").value = [...videoLines, ...audioLines].join("\n");
    const vCount = MEDIA === "video" ? selected.size : other.size;
    const aCount = MEDIA === "video" ? other.size : selected.size;
    const parts = [];
    if (vCount)
        parts.push(vCount + " video" + (vCount === 1 ? "" : "s"));
    if (aCount)
        parts.push(aCount + " audio");
    const summary = parts.join(" + ");
    const requestType = gift ? "Gift" : "Trade";
    document.getElementById("formSubject").value = requestType + " - " + summary;
    document.getElementById("formFromName").value = "Mazing’s Collection";
    const form = e.currentTarget;
    const payload = Object.fromEntries(new FormData(form));
    const submittedIds = [...selected.keys()];
    const submittedOtherIds = [...other.keys()];
    const sendButton = document.getElementById("sendBtn");
    const controls = [...form.querySelectorAll("input, textarea, button")].filter(control => !control.disabled);
    sendingRequest = true;
    controls.forEach(control => control.disabled = true);
    sendButton.textContent = "Sending…";
    document.getElementById("closeRequest").disabled = true;
    let confirmed = false;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
        const response = await fetch(form.action, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Accept": "application/json" },
            body: JSON.stringify(payload),
            signal: controller.signal
        });
        const result = await response.json();
        if (!response.ok || result.success !== true) {
            showFormError("Your request could not be sent. Your selections and details have been kept. Please try again in a moment.");
        } else {
            confirmed = true;
        }
    } catch {
        showFormError("I couldn't confirm that your request was sent. Your selections are still saved. Please wait a few minutes before retrying or email me directly to avoid a duplicate request.");
    } finally {
        clearTimeout(timeout);
        sendingRequest = false;
        controls.forEach(control => control.disabled = false);
        document.getElementById("closeRequest").disabled = false;
        sendButton.textContent = "Send request";
    }
    if (!confirmed) return;

    // Only clear the recordings included in a confirmed request.
    rememberSubmit(fp);
    submittedIds.forEach(id => selected.delete(id));
    const remainingOwn = loadSelections(LS_KEY);
    submittedIds.forEach(id => remainingOwn.delete(id));
    remainingOwn.forEach((recording, id) => selected.set(id, recording));
    const remainingOther = otherSelections();
    submittedOtherIds.forEach(id => remainingOther.delete(id));
    saveSelections(LS_KEY, selected);
    saveSelections(LS_OTHER_KEY, remainingOther);
    form.reset();
    updateGiftWarn();
    updateTray();
    render();
    form.hidden = true;
    document.getElementById("requestHint").hidden = true;
    document.getElementById("sheetTitle").textContent = "Request sent";
    const confirmation = document.getElementById("requestSuccess");
    confirmation.hidden = false;
    document.getElementById("sentSummary").textContent = requestType + " request — " + summary;
    confirmation.focus();
});
document.getElementById("finishRequest").onclick = closeModal;
window.addEventListener("pageshow", e => {
    if (e.persisted && !sendingRequest) {
        selected.clear();
        loadSelections(LS_KEY).forEach((recording, id) => selected.set(id, recording));
        updateTray();
        render();
    }
});
function escapeHTML(s) { return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
if (typeof Papa === "undefined")
    showLoadError();
else
    loadCollection();
