function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validateRange(start, end) {
  if (!validDate(start) || !validDate(end) || start > end) {
    const error = new Error('Choose valid start and end dates (YYYY-MM-DD), with the start on or before the end.');
    error.status = 400;
    throw error;
  }
}
module.exports = { validDate, validateRange };
