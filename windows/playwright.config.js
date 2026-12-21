// Automatic checks for Quill for Windows. They start the real app, type, format,
// save and reopen files in every format, try the AI proofreader against a pretend
// Gemini server, and take screenshots.
module.exports = {
  testDir: './test',
  timeout: 180000,
  workers: 1,
  reporter: [['list']],
  use: { trace: 'off' },
};
