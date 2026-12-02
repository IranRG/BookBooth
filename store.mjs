import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// One Node process owns this file. Each write is finished before the next
// request can check availability. Never await between a booking check and save.
export function openStore(folder) {
  mkdirSync(folder, { recursive: true });
  const file = path.join(folder, 'bookbooth.json');

  function save(data) {
    // Replace the old file only after writing the entire new one successfully.
    writeFileSync(file + '.tmp', JSON.stringify(data, null, 2), 'utf8');
    renameSync(file + '.tmp', file);
  }

  function read() {
    // The file contains text; parsing it gives the server the users, sessions and bookings arrays.
    const data = JSON.parse(readFileSync(file, 'utf8'));
    // Older files have no reviews yet. Keep every existing account and booking.
    if (data.reviews === undefined) data.reviews = [];
    if (!Array.isArray(data.reviews)) throw new Error('Invalid reviews in BookBooth data file.');
    if (!Array.isArray(data.users) || !Array.isArray(data.sessions) || !Array.isArray(data.bookings)) {
      throw new Error('Invalid BookBooth data file. Restore a backup before starting.');
    }
    return data;
  }

  if (!existsSync(file)) save({ users: [], sessions: [], bookings: [], reviews: [] });
  read(); // Check existing data before accepting requests. Never silently erase it.
  return { read, save };
}
