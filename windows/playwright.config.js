// Automatic checks for Quill for Windows. They start the real app, type, format,
// save and reopen files in every format, run the proofreader, try smoother sentences against a pretend
// Gemini server, and take screenshots.
module.exports = {
  testDir: './test',
  timeout: 300000,
  workers: 1,
  reporter: [['list']],
  use: { trace: 'off' },
};
