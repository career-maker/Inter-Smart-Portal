// Typing a date as DD-MM-YYYY: the dashes are added as soon as the day and the month are complete.

/** "2026-12-07" (or a longer ISO time) to "07-12-2026". Anything else gives "". */
export function isoToTyped(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
}

/** "7-12-2026" to "2026-12-07". Not a full or real date: "". */
export function typedToIso(text: string): string {
  const m = /^(\d{1,2})\D(\d{1,2})\D(\d{4})$/.exec(text.trim());
  if (!m) return "";
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const at = new Date(Date.UTC(y, mo - 1, d));
  if (y < 1900 || at.getUTCMonth() !== mo - 1 || at.getUTCDate() !== d) return "";
  return `${m[3]}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** What to show after a key at the end of the box. While deleting, the text is left as it is. */
export function formatTyped(text: string, before: string): string {
  const iso = isoToTyped(text.trim());
  if (iso) return iso; // pasted as 2026-12-07
  if (text.length < before.length) return text.replace(/[^\d-]/g, "");
  let day = "", month = "", year = "", part = 0;
  for (const c of text) {
    const digit = c >= "0" && c <= "9";
    if (part === 0) {
      if (digit) day += c;
      if (day && (!digit || day.length === 2 || day > "3")) { day = day.padStart(2, "0"); part = 1; }
    } else if (part === 1) {
      if (digit) month += c;
      if (month && (!digit || month.length === 2 || month > "1")) { month = month.padStart(2, "0"); part = 2; }
    } else if (digit && year.length < 4) year += c;
  }
  return day + (part > 0 ? "-" : "") + month + (part > 1 ? "-" : "") + year;
}
