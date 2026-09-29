export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function mergeRecipientInputs(text: string, csvEmails: string[]) {
  const textEmails = text
    .split(/[\n,]+/)
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  const allEmails = [...textEmails, ...csvEmails];
  const invalidEmails = allEmails.filter((email) => !EMAIL_PATTERN.test(email));
  const uniqueValidEmails = Array.from(
    new Set(allEmails.filter((email) => EMAIL_PATTERN.test(email)))
  );

  return { uniqueValidEmails, invalidEmails };
}

export function parseCsvEmails(csv: string): string[] {
  csv = csv.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < csv.length; index++) {
    const character = csv[index];
    if (quoted) {
      if (character === '"' && csv[index + 1] === '"') {
        field += '"';
        index++;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.trim() === "") {
      quoted = true;
    } else if (character === ",") {
      row.push(field.trim());
      field = "";
    } else if (character === "\n" || character === "\r") {
      row.push(field.trim());
      if (row.some((value) => value)) rows.push(row);
      row = [];
      field = "";
      if (character === "\r" && csv[index + 1] === "\n") index++;
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  row.push(field.trim());
  if (row.some((value) => value)) rows.push(row);
  if (rows.length === 0) throw new Error("CSV is empty or contains no rows.");

  const emailColumn = rows[0].findIndex(
    (value) => value.toLowerCase() === "email"
  );
  const dataRows = emailColumn >= 0 ? rows.slice(1) : rows;
  const emails = dataRows.map(
    (values) => values[emailColumn >= 0 ? emailColumn : 0] || ""
  );
  const invalidRow = emails.findIndex((email) => !EMAIL_PATTERN.test(email));
  if (invalidRow >= 0) {
    const rowNumber = invalidRow + (emailColumn >= 0 ? 2 : 1);
    throw new Error(
      `CSV contains an invalid or missing email on row ${rowNumber}.`
    );
  }
  if (emails.length === 0) throw new Error("CSV contains no email addresses.");

  return emails.map((email) => email.toLowerCase());
}
