// Prevent overlapping timer work; release the guard after success or failure.
module.exports = function createTaskGuard() {
  let running = false;
  return async function run(task) {
    if (running) return false;
    running = true;
    try { await task(); return true; }
    finally { running = false; }
  };
};
