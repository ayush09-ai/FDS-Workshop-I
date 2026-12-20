const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const todayKey = () => {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(new Date());
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${map.year}-${map.month}-${map.day}`;
};

const isValidDateKey = (str) => {
    if (typeof str !== "string" || !DATE_REGEX.test(str)) {
        return false;
    }
    const [y, m, d] = str.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

const daysBetween = (start, end) => {
    const [sy, sm, sd] = start.split("-").map(Number);
    const [ey, em, ed] = end.split("-").map(Number);
    const msPerDay = 1000 * 60 * 60 * 24;
    return Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / msPerDay) + 1;
};

module.exports = {
    todayKey,
    isValidDateKey,
    daysBetween,
};
