const CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vSoRy5TtpW0igavzsGeFPJyxVmfShOncsDrRO_e3CI0MjASPeoL3KJCIs121cMyfwQdzKntycu-BAV3/pub?gid=466451151&single=true&output=csv";
let rows = [];
const CATEGORY_ORDER = ["Looking for Original Files", "VOB – Missing Smalls", "Wants"];
const CATEGORY_LABELS = {
    "want": "Wants",
    "wants": "Wants",
    "looking for original files": "Looking for Original Files",
    "original": "Looking for Original Files",
    "original wanted": "Looking for Original Files",
    "looking for original": "Looking for Original Files",
    "looking for originals": "Looking for Original Files",
    "vob missing smalls": "VOB – Missing Smalls",
    "vob – missing smalls": "VOB – Missing Smalls",
    "vob - missing smalls": "VOB – Missing Smalls",
    "vob missing small": "VOB – Missing Smalls"
};
const openCategories = new Set();
function field(row, name) {
    return String(row[name] ?? "").trim();
}
const get = {
    category: row => field(row, "Category"),
    title: row => field(row, "Title"),
    date: row => field(row, "Date"),
    master: row => field(row, "Master"),
    format: row => field(row, "Format"),
    size: row => field(row, "Size")
};
function normaliseCategory(value) {
    const key = value.toLowerCase().replace(/\s+/g, " ").trim();
    return CATEGORY_LABELS[key] || "";
}
function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function rowSearchText(row) {
    return [get.title(row), get.date(row), get.master(row), get.format(row), get.size(row), get.category(row)].join(" ").toLowerCase();
}
// Ignore the leading article when sorting, but keep it in the displayed title.
function sortTitle(title) {
    return title.trim().replace(/^The\s+/i, "");
}
function compareTitles(first, second) {
    return sortTitle(first).localeCompare(sortTitle(second), undefined, { sensitivity: "base" });
}
function render() {
    const query = document.getElementById("search").value.trim().toLowerCase();
    const matched = rows.filter(row => !query || rowSearchText(row).includes(query));
    const countTitles = new Set(matched.map(get.title)).size;
    document.getElementById("resultCount").textContent =
        `${matched.length} item${matched.length === 1 ? "" : "s"} · ${countTitles} title${countTitles === 1 ? "" : "s"}`;
    const list = document.getElementById("list");
    list.innerHTML = "";
    CATEGORY_ORDER.forEach(category => {
        const categoryRows = matched.filter(row => normaliseCategory(get.category(row)) === category);
        categoryRows.sort((a, b) => compareTitles(get.title(a), get.title(b)) || get.date(a).localeCompare(get.date(b)));
        const section = document.createElement("section");
        section.className = "category";
        const head = document.createElement("button");
        head.className = "category-head";
        head.type = "button";
        head.setAttribute("aria-expanded", (query || openCategories.has(category)) ? "true" : "false");
        head.innerHTML = `<h2>${escapeHTML(category)}</h2><span class="count">${categoryRows.length} item${categoryRows.length === 1 ? "" : "s"}</span><span class="chev">›</span>`;
        const content = document.createElement("div");
        content.className = "category-content" + ((query || openCategories.has(category)) ? " open" : "");
        head.addEventListener("click", () => {
            if (content.classList.contains("open"))
                openCategories.delete(category);
            else
                openCategories.add(category);
            const expanded = content.classList.toggle("open");
            head.setAttribute("aria-expanded", String(expanded));
        });
        if (!categoryRows.length) {
            const empty = document.createElement("div");
            empty.className = "item";
            empty.textContent = query ? "No matching items." : "No items currently listed.";
            content.appendChild(empty);
        }
        categoryRows.forEach(row => {
            const item = document.createElement("div");
            item.className = "item";
            const details = [get.date(row), get.master(row), get.format(row), get.size(row)].filter(Boolean);
            item.innerHTML = `<strong>${escapeHTML(get.title(row))}</strong>${details.length ? ` <span class="want-details">— ${details.map(escapeHTML).join(" — ")}</span>` : ""}`;
            content.appendChild(item);
        });
        section.appendChild(head);
        section.appendChild(content);
        list.appendChild(section);
    });
}
document.getElementById("search").addEventListener("input", render);
function loadWants() {
    Papa.parse(CSV_URL, {
        download: true,
        header: true,
        transformHeader: header => header.trim(),
        skipEmptyLines: true,
        complete: result => {
            // Keep uncategorised entries in the sheet, but off the public list.
            if (!result.meta.fields?.includes("Title") || !result.meta.fields?.includes("Category"))
                return showLoadError();
            rows = result.data.filter(row => get.title(row) && normaliseCategory(get.category(row)));
            render();
        },
        error: showLoadError
    });
}
function showLoadError() {
    document.getElementById("resultCount").textContent = "Unable to load the Wants spreadsheet.";
    document.getElementById("list").innerHTML = '<div class="error">The list could not be loaded. Please try refreshing the page.</div>';
}
if (typeof Papa === "undefined")
    showLoadError();
else
    loadWants();
