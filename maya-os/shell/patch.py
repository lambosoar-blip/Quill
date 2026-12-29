"""Takes Maya's page and mind from the Mac app and fits them to Maya OS. Stops if something expected is missing,
so a change in the Mac app can't slip through half fitted. patch.py <quill repo> <target folder>"""
import pathlib, shutil, sys
repo, out = map(pathlib.Path, sys.argv[1:3])
mac = repo / 'mac/Maya'
shutil.rmtree(out, ignore_errors=True)
shutil.copytree(mac / 'web', out)

def fit(source, target, changes):
    text = source.read_text('utf-8')
    for old, new in changes:
        if old not in text: sys.exit(f'{source}: not found any more: {old!r}')
        text = text.replace(old, new)
    (out / target).write_text(text, 'utf-8')

fit(mac / 'web/ui.js', 'ui.js', [
    ("window.webkit.messageHandlers.maya.postMessage({ name: name, args: JSON.stringify(args || {}) });", "OS.tell(name, JSON.stringify(args || {}));"),
    ('Stop on this Mac', 'Stop on this computer')])
fit(mac / 'web/index.html', 'index.html', [
    ("window.webkit.messageHandlers.maya.postMessage({ name: 'oops', args: what + ', line ' + line });", "window.webkit.messageHandlers.maya.postMessage(JSON.stringify({ name: 'log', args: ['page: ' + what + ', line ' + line] }));"),
    ('<link rel="stylesheet" href="ui.css">', '<link rel="stylesheet" href="ui.css">\n<link rel="stylesheet" href="os.css">'),
    ('<script src="ui.js"></script>', ''.join(f'<script src="{n}.js"></script>\n' for n in ('host', 'sync', 'brain', 'ui', 'os'))),
    ('this Mac', 'this computer')])
fit(mac / 'app/brain.js', 'brain.js', [
    ('in an app on their Mac.', 'on their computer, which starts from a USB stick into Maya OS. You are its home screen; there is no other desktop.'),
    ('This Mac', 'This computer'),
    ('You cannot send mail, change files or buy anything.', 'You can also show the documents of the user at the right of the screen, and open the web browser. You see only the names of documents, not what is in them. You cannot send mail, change files or buy anything.'),
    ("  { name: 'offer_page',", "  { name: 'show_documents', description: 'Show the files of the user at the right of the screen, when they ask to see their documents, pictures, music or downloads, or one file.',\n"
     "    parameters: { type: 'OBJECT', properties: { folder: { type: 'STRING', enum: ['documents', 'downloads', 'pictures', 'music'] }, file: { type: 'STRING', description: 'Only to open one file: words from its name.' } } } },\n"
     "  { name: 'open_browser', description: 'Open the web browser, when the user asks for it. With an address only if the user gave or named that site.',\n"
     "    parameters: { type: 'OBJECT', properties: { url: { type: 'STRING' } } } },\n  { name: 'offer_page',"),
    ("  if (name === 'offer_page') {", "  if (name === 'show_documents') return done(host.documents(trim(a.folder), trim(a.file)));\n"
     "  if (name === 'open_browser') {\n    if (a.url && !webAddress(a.url)) return done('That is not a web address.');\n    host.open(a.url || ''); return done('The browser is opening.');\n  }\n  if (name === 'offer_page') {")])
shutil.copy(repo / 'maya/src/sync.js', out)
for name in ('host.js', 'os.js', 'os.css'): shutil.copy(repo / 'maya-os/shell' / name, out)
