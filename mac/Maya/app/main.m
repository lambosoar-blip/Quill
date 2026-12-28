// Maya for the Mac: the native side. A window, a menu bar item, files, network, voice and notifications.
// What she thinks is in brain.js (it runs here, in JavaScriptCore); what the window shows is in ../web.
// One app for OS X 10.11 to today, Intel and Apple silicon. Anything newer than 10.11 stays behind @available;
// the build stops if something is not.
#import <Cocoa/Cocoa.h>
#import <JavaScriptCore/JavaScriptCore.h>
#import <WebKit/WebKit.h>
#import <Security/Security.h>
#import <CommonCrypto/CommonCrypto.h>
#import <UserNotifications/UserNotifications.h>
#pragma clang diagnostic ignored "-Wdeprecated-declarations"  // the old names are the ones 10.11 has

static NSString *const kID = @"com.vibing.maya";

// ------------------------------------------------------------ locks for sync.js
// A record is AES-256-CBC, then signed with HMAC-SHA256 over everything and its number: 1 | IV | locked text | signature.
// maya/src/together.js does the same on the iPhone.

static NSData *utf8(NSString *s) { return [s dataUsingEncoding:NSUTF8StringEncoding] ?: NSData.data; }
static NSData *bytesOf(NSString *hex) {
    NSMutableData *d = [NSMutableData data];
    for (NSUInteger i = 0; i + 1 < hex.length; i += 2) { unsigned char b = strtoul([hex substringWithRange:NSMakeRange(i, 2)].UTF8String, NULL, 16); [d appendBytes:&b length:1]; }
    return d;
}
static NSString *hexOf(NSData *d) {
    NSMutableString *s = [NSMutableString string];
    for (NSUInteger i = 0; i < d.length; i++) [s appendFormat:@"%02x", ((const unsigned char *)d.bytes)[i]];
    return s;
}
static NSData *sign(NSData *key, NSArray<NSData *> *parts) {
    CCHmacContext c;
    CCHmacInit(&c, kCCHmacAlgSHA256, key.bytes, key.length);
    for (NSData *p in parts) CCHmacUpdate(&c, p.bytes, p.length);
    NSMutableData *out = [NSMutableData dataWithLength:CC_SHA256_DIGEST_LENGTH];
    CCHmacFinal(&c, out.mutableBytes);
    return out;
}
static NSData *aes(CCOperation way, NSData *key, const void *iv, const void *in, size_t length) {
    if (key.length != kCCKeySizeAES256) return nil;
    NSMutableData *out = [NSMutableData dataWithLength:length + kCCBlockSizeAES128];
    size_t done = 0;
    if (CCCrypt(way, kCCAlgorithmAES, kCCOptionPKCS7Padding, key.bytes, key.length, iv, in, length, out.mutableBytes, out.length, &done) != kCCSuccess) return nil;
    out.length = done;
    return out;
}
static NSString *lockText(NSData *enc, NSData *mac, NSString *ident, NSString *words) {
    unsigned char head[17] = {1};
    if (SecRandomCopyBytes(kSecRandomDefault, 16, head + 1) != errSecSuccess) abort();
    NSData *text = utf8(words), *locked = aes(kCCEncrypt, enc, head + 1, text.bytes, text.length);
    if (!locked) abort();  // never send anything unlocked
    NSMutableData *all = [NSMutableData dataWithBytes:head length:17];
    [all appendData:locked];
    [all appendData:sign(mac, @[[all copy], utf8(ident)])];
    return [all base64EncodedStringWithOptions:0];
}
static NSString *unlockText(NSData *enc, NSData *mac, NSString *ident, NSString *blob) {
    NSData *all = [[NSData alloc] initWithBase64EncodedString:blob options:0];
    if (all.length < 17 + 16 + 32 || ((const unsigned char *)all.bytes)[0] != 1) return nil;
    NSData *body = [all subdataWithRange:NSMakeRange(0, all.length - 32)], *mine = sign(mac, @[body, utf8(ident)]);
    unsigned char wrong = 0;
    for (int i = 0; i < 32; i++) wrong |= ((const unsigned char *)mine.bytes)[i] ^ ((const unsigned char *)all.bytes)[body.length + i];
    if (wrong) return nil;
    NSData *text = aes(kCCDecrypt, enc, (const char *)body.bytes + 1, (const char *)body.bytes + 17, body.length - 17);
    return text ? [[NSString alloc] initWithData:text encoding:NSUTF8StringEncoding] : nil;
}

@interface Maya : NSObject <NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate, NSURLSessionDataDelegate,
                            NSSpeechSynthesizerDelegate, NSUserNotificationCenterDelegate, UNUserNotificationCenterDelegate, NSMenuDelegate>
@end

@implementation Maya {
    NSWindow *window;
    WKWebView *web;
    NSStatusItem *item;
    NSMenuItem *speakItem, *stateItem;
    JSContext *js;
    JSValue *brain;
    NSString *folder;
    NSURLSession *session;
    NSMutableSet *stay;          // requests that must not follow a redirect
    NSSpeechSynthesizer *voice;
    NSString *voiceID;           // which message is being spoken
    NSArray *voiceList;
    BOOL loaded, pending, unreadShown;
    int attempt;                 // ways tried to open her page
    NSTextField *cover;          // over the window until her page has something to show
    id activity;
}

// ------------------------------------------------------------ files

- (NSString *)path:(NSString *)name { return [folder stringByAppendingPathComponent:name.lastPathComponent]; }

- (NSString *)readFile:(NSString *)name {
    NSData *d = [NSData dataWithContentsOfFile:[self path:name]];
    if (!d) return nil;
    NSString *s = [[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding];
    return s ?: [[NSString alloc] initWithData:d encoding:NSWindowsCP1252StringEncoding];  // edited in another program
}

- (void)writeFile:(NSString *)name text:(NSString *)text {
    NSString *p = [self path:name];
    NSError *e = nil;
    if (![[text dataUsingEncoding:NSUTF8StringEncoding] writeToFile:p options:NSDataWritingAtomic error:&e]) [self log:[NSString stringWithFormat:@"write %@: %@", name, e.localizedDescription]];
    [NSFileManager.defaultManager setAttributes:@{NSFilePosixPermissions: @0600} ofItemAtPath:p error:nil];
}

- (void)log:(NSString *)line {
    NSLog(@"%@", line);
    NSString *p = [self path:@"problems.txt"];
    NSString *old = [NSString stringWithContentsOfFile:p encoding:NSUTF8StringEncoding error:nil] ?: @"";
    if (old.length > 60000) old = [old substringFromIndex:30000];
    [[old stringByAppendingFormat:@"%@  %@\n", NSDate.date, line] writeToFile:p atomically:YES encoding:NSUTF8StringEncoding error:nil];
}

// ------------------------------------------------------------ start

- (void)applicationDidFinishLaunching:(NSNotification *)note {
    folder = [NSSearchPathForDirectoriesInDomains(NSApplicationSupportDirectory, NSUserDomainMask, YES).firstObject stringByAppendingPathComponent:@"Maya"];
#ifdef MAYA_TEST
    folder = NSProcessInfo.processInfo.environment[@"MAYA_HOME"] ?: folder;
#endif
    [NSFileManager.defaultManager createDirectoryAtPath:folder withIntermediateDirectories:YES attributes:@{NSFilePosixPermissions: @0700} error:nil];
    stay = [NSMutableSet set];
    NSURLSessionConfiguration *c = NSURLSessionConfiguration.ephemeralSessionConfiguration;
    c.timeoutIntervalForRequest = 90;
    session = [NSURLSession sessionWithConfiguration:c delegate:self delegateQueue:NSOperationQueue.mainQueue];

    [self makeMenus];
    [self makeWindow];
    [self wakeBrain];

    if (@available(macOS 10.14, *)) {
        UNUserNotificationCenter *n = UNUserNotificationCenter.currentNotificationCenter;
        n.delegate = self;
    }
    NSUserNotificationCenter.defaultUserNotificationCenter.delegate = self;

    [NSWorkspace.sharedWorkspace.notificationCenter addObserver:self selector:@selector(macWoke:) name:NSWorkspaceDidWakeNotification object:nil];
    // Keeps the clock below honest. The Mac can still go to sleep as usual.
    activity = [NSProcessInfo.processInfo beginActivityWithOptions:NSActivityUserInitiatedAllowingIdleSystemSleep reason:@"Doing things at set times"];
    NSTimer *t = [NSTimer timerWithTimeInterval:30 target:self selector:@selector(tick:) userInfo:nil repeats:YES];
    [NSRunLoop.mainRunLoop addTimer:t forMode:NSRunLoopCommonModes];

    if ([self opensAtLogin]) [self writeAgent];  // in case the app was moved
    if (![NSProcessInfo.processInfo.arguments containsObject:@"--login"]) [self showWindow:nil];
    [self performSelector:@selector(tick:) withObject:nil afterDelay:5];
#ifdef MAYA_TEST
    [NSTimer scheduledTimerWithTimeInterval:0.3 target:self selector:@selector(testStep:) userInfo:nil repeats:YES];
#endif
}

- (void)tick:(id)sender { [brain invokeMethod:@"tick" withArguments:@[]]; }
- (void)macWoke:(NSNotification *)n { [self performSelector:@selector(tick:) withObject:nil afterDelay:30]; }  // the Wi-Fi needs a moment

- (void)wakeBrain {
    js = [[JSContext alloc] init];
    __weak Maya *me = self;
    js.exceptionHandler = ^(JSContext *c, JSValue *e) { [me log:[NSString stringWithFormat:@"brain.js line %@: %@", e[@"line"], e]]; };
    JSValue *host = [JSValue valueWithNewObjectInContext:js];
    host[@"read"] = ^id(NSString *name) { return [me readFile:name] ?: (id)NSNull.null; };
    host[@"write"] = ^(NSString *name, NSString *text) { [me writeFile:name text:text]; };
    host[@"log"] = ^(NSString *line) { [me log:line]; };
    host[@"http"] = ^(NSString *ident, NSString *method, NSString *url, NSString *headers, NSString *body, BOOL follow) { [me request:ident method:method url:url headers:headers body:body follow:follow]; };
    host[@"wait"] = ^(NSString *ident, double ms) {
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(ms * NSEC_PER_MSEC)), dispatch_get_main_queue(), ^{ [me done:ident]; });
    };
    host[@"changed"] = ^{ [me stateChanged]; };
    host[@"notify"] = ^(NSString *title, NSString *text) { [me notify:title text:text]; };
    host[@"speak"] = ^(NSString *ident, NSString *text, NSString *chosen, double rate) { [me speak:ident text:text voice:chosen rate:rate]; };
    host[@"hush"] = ^{ [me hush]; };
    host[@"voices"] = ^NSString *{ return [me voicesJSON]; };
    host[@"onScreen"] = ^BOOL{ return [me onScreen]; };
    host[@"open"] = ^(NSString *url) { NSURL *u = [NSURL URLWithString:url]; if ([@[@"http", @"https"] containsObject:u.scheme.lowercaseString ?: @""]) [NSWorkspace.sharedWorkspace openURL:u]; };
    host[@"files"] = ^{ [me showFiles:nil]; };
    host[@"atLogin"] = ^BOOL{ return [me opensAtLogin]; };
    host[@"login"] = ^{ [me toggleLogin]; };
    host[@"dice"] = ^NSArray *(int n) {  // random bytes for a sync code; without them there must be no code at all
        NSMutableArray *a = [NSMutableArray array];
        for (unsigned char b; n > 0; n--) { if (SecRandomCopyBytes(kSecRandomDefault, 1, &b) != errSecSuccess) abort(); [a addObject:@(b)]; }
        return a;
    };
    host[@"hmac"] = ^NSString *(NSString *key, NSString *code, NSString *text) { return hexOf(sign(key.length ? bytesOf(key) : utf8(code), @[utf8(text)])); };
    host[@"lock"] = ^NSString *(NSString *enc, NSString *mac, NSString *ident, NSString *words) { return lockText(bytesOf(enc), bytesOf(mac), ident, words); };
    host[@"unlock"] = ^id(NSString *enc, NSString *mac, NSString *ident, NSString *blob) { return unlockText(bytesOf(enc), bytesOf(mac), ident, blob) ?: (id)NSNull.null; };
#ifdef MAYA_TEST
    NSDictionary *env = NSProcessInfo.processInfo.environment;
    if (env[@"MAYA_SYNC"]) host[@"sync"] = env[@"MAYA_SYNC"];
    if (env[@"MAYA_API"]) { host[@"api"] = env[@"MAYA_API"]; host[@"music"] = env[@"MAYA_MUSIC"]; }
#endif
    js[@"host"] = host;
    for (NSString *name in @[@"sync", @"brain"]) {
        NSURL *u = [NSBundle.mainBundle URLForResource:name withExtension:@"js"];
        [js evaluateScript:[NSString stringWithContentsOfURL:u encoding:NSUTF8StringEncoding error:nil] withSourceURL:u];
    }
    brain = js[@"Brain"];
    [brain invokeMethod:@"start" withArguments:@[]];
}

// ------------------------------------------------------------ window

- (void)makeWindow {
    window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 980, 720)
        styleMask:NSTitledWindowMask | NSClosableWindowMask | NSMiniaturizableWindowMask | NSResizableWindowMask backing:NSBackingStoreBuffered defer:NO];
    window.title = @"Maya";
    window.releasedWhenClosed = NO;
    window.delegate = self;
    window.contentMinSize = NSMakeSize(820, 560);
    window.appearance = [NSAppearance appearanceNamed:NSAppearanceNameVibrantDark];
    window.backgroundColor = [NSColor colorWithSRGBRed:20/255.0 green:25/255.0 blue:27/255.0 alpha:1];
    window.collectionBehavior = NSWindowCollectionBehaviorFullScreenPrimary;
    [window center];
    window.frameAutosaveName = @"Maya";

    WKWebViewConfiguration *c = [[WKWebViewConfiguration alloc] init];
    [c.userContentController addScriptMessageHandler:self name:@"maya"];
    if (@available(macOS 10.12, *)) c.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    web = [[WKWebView alloc] initWithFrame:[window.contentView bounds] configuration:c];
    web.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    web.navigationDelegate = self;
    [window.contentView addSubview:web];
    cover = [[NSTextField alloc] initWithFrame:[window.contentView bounds]];
    cover.autoresizingMask = web.autoresizingMask;
    cover.editable = NO; cover.bezeled = NO; cover.drawsBackground = YES;
    cover.backgroundColor = window.backgroundColor;
    cover.textColor = [NSColor colorWithSRGBRed:.72 green:.77 blue:.77 alpha:1];
    cover.font = [NSFont systemFontOfSize:14];
    [window.contentView addSubview:cover positioned:NSWindowAbove relativeTo:web];
    [self loadPage];
}
// First as a file. If that shows nothing, as one piece of text with everything inside. If that fails too, say so.
- (void)loadPage {
    attempt++;
    // Full paths matter: NSBundle's own URLs are relative ones, and WebKit on 10.11 quietly refuses to open those.
    NSString *dir = [NSBundle.mainBundle.resourcePath stringByAppendingPathComponent:@"web"];
    int mine = attempt;
#ifdef MAYA_TEST
    if (attempt == 1 && NSProcessInfo.processInfo.environment[@"MAYA_FALLBACK"]) attempt = mine = 2;
#endif
    if (mine == 1) {
        [web loadFileURL:[NSURL fileURLWithPath:[dir stringByAppendingPathComponent:@"index.html"]] allowingReadAccessToURL:[NSURL fileURLWithPath:dir isDirectory:YES]];
    } else if (mine == 2) {
        NSString *(^text)(NSString *) = ^(NSString *name) { return [NSString stringWithContentsOfFile:[dir stringByAppendingPathComponent:name] encoding:NSUTF8StringEncoding error:nil] ?: @""; };
        NSString *face = [[NSData dataWithContentsOfFile:[dir stringByAppendingPathComponent:@"face/portrait.jpg"]] base64EncodedStringWithOptions:0] ?: @"";
        NSString *css = [text(@"ui.css") stringByReplacingOccurrencesOfString:@"face/portrait.jpg" withString:[@"data:image/jpeg;base64," stringByAppendingString:face]];
        NSString *page = [text(@"index.html") stringByReplacingOccurrencesOfString:@"<link rel=\"stylesheet\" href=\"ui.css\">" withString:[NSString stringWithFormat:@"<style>%@</style>", css]];
        page = [page stringByReplacingOccurrencesOfString:@"<script src=\"ui.js\"></script>" withString:[NSString stringWithFormat:@"<script>%@</script>", text(@"ui.js")]];
        [web loadHTMLString:page baseURL:nil];
    } else return [self cannotShow:@"her page does not open"];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 6 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        if (self->loaded || self->attempt != mine) return;
        [self log:[NSString stringWithFormat:@"window: way %d of opening the page showed nothing", mine]];
        [self loadPage];
    });
}
- (void)cannotShow:(NSString *)why {
    if (!cover) return;
    NSString *log = [NSString stringWithContentsOfFile:[self path:@"problems.txt"] encoding:NSUTF8StringEncoding error:nil] ?: @"";
    if (log.length > 1500) log = [log substringFromIndex:log.length - 1500];
    cover.selectable = YES;
    cover.stringValue = [NSString stringWithFormat:@"\n   Maya could not open her window: %@.\n   Please send Claude a picture of this.\n\n   macOS %@, Maya %@\n\n%@", why,
        NSProcessInfo.processInfo.operatingSystemVersionString, NSBundle.mainBundle.infoDictionary[@"CFBundleShortVersionString"], log];
}
// Only her own page is ever shown here; every link goes to the browser.
- (void)webView:(WKWebView *)w decidePolicyForNavigationAction:(WKNavigationAction *)a decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    decide(a.request.URL.isFileURL || [a.request.URL.absoluteString isEqualToString:@"about:blank"] ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}
- (void)webView:(WKWebView *)w didFailProvisionalNavigation:(WKNavigation *)n withError:(NSError *)e { [self log:[@"page: " stringByAppendingString:e.localizedDescription]]; }
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)w { [self log:@"window: the page stopped and was opened again"]; if (loaded) attempt = 0; loaded = NO; [self loadPage]; }

- (void)userContentController:(WKUserContentController *)c didReceiveScriptMessage:(WKScriptMessage *)m {
    NSDictionary *d = m.body;
    if (![d isKindOfClass:NSDictionary.class] || ![d[@"name"] isKindOfClass:NSString.class] || ![d[@"args"] isKindOfClass:NSString.class]) return;
    if ([d[@"name"] isEqualToString:@"loaded"]) { loaded = YES; [self stateChanged]; return; }
    if ([d[@"name"] isEqualToString:@"oops"]) return [self log:[@"window: " stringByAppendingString:d[@"args"]]];
    [brain invokeMethod:@"command" withArguments:@[d[@"name"], d[@"args"]]];
}

- (BOOL)onScreen { return window.visible && !window.miniaturized; }

// Several changes in a row become one.
- (void)stateChanged {
    if (pending) return;
    pending = YES;
    dispatch_async(dispatch_get_main_queue(), ^{
        self->pending = NO;
        [self updateMenuBar];
        if (!self->loaded || ![self onScreen]) return;
        NSString *s = [[self->brain invokeMethod:@"state" withArguments:@[]] toString];
        if (![s hasPrefix:@"{"]) { [self log:@"window: brain.js gave no state"]; return [self cannotShow:@"her mind did not start"]; }
        s = [[s stringByReplacingOccurrencesOfString:@"\u2028" withString:@"\\u2028"] stringByReplacingOccurrencesOfString:@"\u2029" withString:@"\\u2029"];
        [self->web evaluateJavaScript:[NSString stringWithFormat:@"Maya.show(%@);0", s] completionHandler:^(id r, NSError *e) {
            if (e) { [self log:[NSString stringWithFormat:@"window: %@ %@", e.localizedDescription, e.userInfo]]; return [self cannotShow:@"her page has a fault"]; }
            [self->cover removeFromSuperview]; self->cover = nil;
        }];
    });
}

- (void)showWindow:(id)sender {
    [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
    [window makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
    [web evaluateJavaScript:@"window.Maya&&Maya.awake(true);0" completionHandler:nil];
    [self stateChanged];
}
- (void)showSettings:(id)sender { [self showWindow:nil]; [web evaluateJavaScript:@"window.Maya&&Maya.go('settings');0" completionHandler:nil]; }
- (BOOL)applicationShouldHandleReopen:(NSApplication *)a hasVisibleWindows:(BOOL)yes { [self showWindow:nil]; return YES; }
- (void)windowDidBecomeKey:(NSNotification *)n { [brain invokeMethod:@"setVisible" withArguments:@[@YES]]; [window makeFirstResponder:web]; }
- (void)windowDidResignKey:(NSNotification *)n { [brain invokeMethod:@"setVisible" withArguments:@[@NO]]; }
- (void)windowDidMiniaturize:(NSNotification *)n { [web evaluateJavaScript:@"Maya.awake(false);0" completionHandler:nil]; }
- (void)windowDidDeminiaturize:(NSNotification *)n { [web evaluateJavaScript:@"Maya.awake(true);0" completionHandler:nil]; [self stateChanged]; }
- (void)windowWillClose:(NSNotification *)n {  // she stays in the menu bar
    [brain invokeMethod:@"setVisible" withArguments:@[@NO]];
    [web evaluateJavaScript:@"Maya.awake(false);0" completionHandler:nil];
    [self hush];
    dispatch_async(dispatch_get_main_queue(), ^{ [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory]; });
}

// ------------------------------------------------------------ menus

- (NSMenuItem *)add:(NSString *)title to:(NSMenu *)m action:(SEL)a key:(NSString *)k target:(id)t {
    NSMenuItem *i = [m addItemWithTitle:title action:a keyEquivalent:k];
    i.target = t;
    return i;
}
- (void)makeMenus {
    NSMenu *bar = [[NSMenu alloc] init];
    NSMenu *(^sub)(NSString *) = ^(NSString *title) {
        NSMenu *m = [[NSMenu alloc] initWithTitle:title];
        [bar addItemWithTitle:title action:nil keyEquivalent:@""].submenu = m;
        return m;
    };
    NSMenu *m = sub(@"Maya");
    [self add:@"About Maya" to:m action:@selector(orderFrontStandardAboutPanel:) key:@"" target:NSApp];
    [m addItem:NSMenuItem.separatorItem];
    [self add:@"Settings\u2026" to:m action:@selector(showSettings:) key:@"," target:self];
    [m addItem:NSMenuItem.separatorItem];
    [self add:@"Hide Maya" to:m action:@selector(hide:) key:@"h" target:NSApp];
    [self add:@"Quit Maya" to:m action:@selector(terminate:) key:@"q" target:NSApp];
    m = sub(@"Edit");
    [self add:@"Undo" to:m action:@selector(undo:) key:@"z" target:nil];
    [self add:@"Redo" to:m action:@selector(redo:) key:@"Z" target:nil];
    [m addItem:NSMenuItem.separatorItem];
    [self add:@"Cut" to:m action:@selector(cut:) key:@"x" target:nil];
    [self add:@"Copy" to:m action:@selector(copy:) key:@"c" target:nil];
    [self add:@"Paste" to:m action:@selector(paste:) key:@"v" target:nil];
    [self add:@"Select All" to:m action:@selector(selectAll:) key:@"a" target:nil];
    m = sub(@"Window");
    [self add:@"Minimize" to:m action:@selector(performMiniaturize:) key:@"m" target:nil];
    [self add:@"Close" to:m action:@selector(performClose:) key:@"w" target:nil];
    NSApp.mainMenu = bar;
    NSApp.windowsMenu = m;

    item = [NSStatusBar.systemStatusBar statusItemWithLength:NSVariableStatusItemLength];
    item.button.image = [self menuBarImage:NO];
    item.button.toolTip = @"Maya";
    m = [[NSMenu alloc] init];
    m.delegate = self;
    [self add:@"Open Maya" to:m action:@selector(showWindow:) key:@"" target:self];
    stateItem = [m addItemWithTitle:@"" action:nil keyEquivalent:@""];
    [m addItem:NSMenuItem.separatorItem];
    speakItem = [self add:@"Say Her Answers Aloud" to:m action:@selector(toggleSpeak:) key:@"" target:self];
    [self add:@"Show Her Files" to:m action:@selector(showFiles:) key:@"" target:self];
    [m addItem:NSMenuItem.separatorItem];
    [self add:@"Quit Maya" to:m action:@selector(terminate:) key:@"" target:NSApp];
    item.menu = m;
}
- (NSImage *)menuBarImage:(BOOL)dot {
    NSImage *i = [NSImage imageWithSize:NSMakeSize(22, 18) flipped:NO drawingHandler:^BOOL(NSRect r) {
        [@"m" drawAtPoint:NSMakePoint(2, -1) withAttributes:@{NSFontAttributeName: [NSFont fontWithName:@"Georgia" size:17] ?: [NSFont systemFontOfSize:15], NSForegroundColorAttributeName: NSColor.blackColor}];
        [NSColor.blackColor set];
        CGFloat s = dot ? 6 : 2.4;
        [[NSBezierPath bezierPathWithOvalInRect:NSMakeRect(dot ? 16 : 18, dot ? 10 : 3, s, s)] fill];
        return YES;
    }];
    i.template = YES;
    return i;
}
- (NSDictionary *)state { NSString *s = [[brain invokeMethod:@"state" withArguments:@[]] toString]; return [NSJSONSerialization JSONObjectWithData:[s dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil]; }
- (void)updateMenuBar {
    BOOL unread = [[brain invokeMethod:@"unread" withArguments:@[]] toInt32] > 0;
    if (unread != unreadShown) { unreadShown = unread; item.button.image = [self menuBarImage:unread]; }
}
- (void)menuNeedsUpdate:(NSMenu *)m {
    NSDictionary *s = [self state], *meter = s[@"meter"];
    speakItem.state = [s[@"settings"][@"speak"] boolValue] ? NSOnState : NSOffState;
    stateItem.title = [NSString stringWithFormat:@"Google today: %@ requests, %@ searches", meter[@"requests"] ?: @0, meter[@"searches"] ?: @0];
}
- (void)toggleSpeak:(id)sender {
    BOOL on = speakItem.state == NSOnState;
    [brain invokeMethod:@"command" withArguments:@[@"set", on ? @"{\"name\":\"speak\",\"value\":false}" : @"{\"name\":\"speak\",\"value\":true}"]];
}
- (void)showFiles:(id)sender { [NSWorkspace.sharedWorkspace selectFile:[self path:@"diary.md"] inFileViewerRootedAtPath:folder]; }

// ------------------------------------------------------------ open at login, as in Knots

- (NSString *)agentPath { return [NSHomeDirectory() stringByAppendingFormat:@"/Library/LaunchAgents/%@.plist", kID]; }
- (BOOL)opensAtLogin { return [NSFileManager.defaultManager fileExistsAtPath:[self agentPath]]; }
- (void)writeAgent {
    NSString *app = NSBundle.mainBundle.bundlePath;
    if ([app containsString:@"/AppTranslocation/"]) return;  // a temporary place, until the app is moved to Applications
    [NSFileManager.defaultManager createDirectoryAtPath:[self agentPath].stringByDeletingLastPathComponent withIntermediateDirectories:YES attributes:nil error:nil];
    [@{@"Label": kID, @"RunAtLoad": @YES, @"ProgramArguments": @[@"/usr/bin/open", @"-g", @"-a", app, @"--args", @"--login"]} writeToFile:[self agentPath] atomically:YES];
}
- (void)toggleLogin {
    if ([self opensAtLogin]) [NSFileManager.defaultManager removeItemAtPath:[self agentPath] error:nil];
    else [self writeAgent];
}

// ------------------------------------------------------------ network

- (void)done:(NSString *)ident { [brain invokeMethod:@"httpDone" withArguments:@[ident, @0, @"", @"", @""]]; }
- (void)request:(NSString *)ident method:(NSString *)method url:(NSString *)url headers:(NSString *)headers body:(NSString *)body follow:(BOOL)follow {
    NSURL *u = [NSURL URLWithString:url];
    if (!u) {
        dispatch_async(dispatch_get_main_queue(), ^{ [self->brain invokeMethod:@"httpDone" withArguments:@[ident, @0, @"", @"", @"bad address"]]; });
        return;
    }
    NSMutableURLRequest *r = [NSMutableURLRequest requestWithURL:u];
    r.HTTPMethod = method;
    NSDictionary *h = [NSJSONSerialization JSONObjectWithData:[headers dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
    for (NSString *k in h) [r setValue:h[k] forHTTPHeaderField:k];
    if (body.length) r.HTTPBody = [body dataUsingEncoding:NSUTF8StringEncoding];
    if (!follow) r.timeoutInterval = 12;
    __block NSURLSessionDataTask *task = nil;
    task = [session dataTaskWithRequest:r completionHandler:^(NSData *d, NSURLResponse *resp, NSError *e) {
        NSHTTPURLResponse *hr = [resp isKindOfClass:NSHTTPURLResponse.class] ? (id)resp : nil;
        NSString *text = d.length ? ([[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding] ?: [[NSString alloc] initWithData:d encoding:NSISOLatin1StringEncoding]) : @"";
        NSString *where = @"";
        for (NSString *k in hr.allHeaderFields) if ([k caseInsensitiveCompare:@"Location"] == NSOrderedSame) where = hr.allHeaderFields[k];
        [self->stay removeObject:task];
        task = nil;
        [self->brain invokeMethod:@"httpDone" withArguments:@[ident, @(e ? 0 : hr.statusCode), text ?: @"", where, e ? [NSString stringWithFormat:@"%@ (%ld)", e.localizedDescription, (long)e.code] : @""]];
    }];
    if (!follow) [stay addObject:task];
    [task resume];
}
- (void)URLSession:(NSURLSession *)s task:(NSURLSessionTask *)t willPerformHTTPRedirection:(NSHTTPURLResponse *)r newRequest:(NSURLRequest *)q completionHandler:(void (^)(NSURLRequest *))go {
    go([stay containsObject:t] ? nil : q);
}
// An old Mac does not know today's certificate authorities. If the usual check fails, it is made once more with
// Mozilla's list (roots.pem, the one Firefox uses) added. Nothing else is relaxed: a bad certificate is still refused.
- (void)URLSession:(NSURLSession *)s task:(NSURLSessionTask *)t didReceiveChallenge:(NSURLAuthenticationChallenge *)c completionHandler:(void (^)(NSURLSessionAuthChallengeDisposition, NSURLCredential *))answer {
    SecTrustRef trust = c.protectionSpace.serverTrust;
    if (![c.protectionSpace.authenticationMethod isEqualToString:NSURLAuthenticationMethodServerTrust] || !trust) return answer(NSURLSessionAuthChallengePerformDefaultHandling, nil);
    BOOL onlyOurs = NO;
#ifdef MAYA_TEST
    onlyOurs = NSProcessInfo.processInfo.environment[@"MAYA_OWN_ROOTS"] != nil;  // as if this Mac knew nobody
#endif
    if (onlyOurs || ![self trusted:trust]) {
        SecTrustSetAnchorCertificates(trust, (__bridge CFArrayRef)[self roots]);
        SecTrustSetAnchorCertificatesOnly(trust, onlyOurs);
        if (![self trusted:trust]) return answer(NSURLSessionAuthChallengeCancelAuthenticationChallenge, nil);
    }
    answer(NSURLSessionAuthChallengeUseCredential, [NSURLCredential credentialForTrust:trust]);
}
- (BOOL)trusted:(SecTrustRef)t {
    SecTrustResultType r = kSecTrustResultInvalid;
    return SecTrustEvaluate(t, &r) == errSecSuccess && (r == kSecTrustResultUnspecified || r == kSecTrustResultProceed);
}
- (NSArray *)roots {
    static NSArray *known;
    if (known) return known;
    NSString *pem = [NSString stringWithContentsOfURL:[NSBundle.mainBundle URLForResource:@"roots" withExtension:@"pem"] encoding:NSUTF8StringEncoding error:nil];
    NSMutableArray *out = [NSMutableArray array];
    for (NSString *part in [pem componentsSeparatedByString:@"-----BEGIN CERTIFICATE-----"]) {
        NSRange end = [part rangeOfString:@"-----END"];
        if (end.location == NSNotFound) continue;
        NSData *d = [[NSData alloc] initWithBase64EncodedString:[part substringToIndex:end.location] options:NSDataBase64DecodingIgnoreUnknownCharacters];
        SecCertificateRef cert = d ? SecCertificateCreateWithData(NULL, (__bridge CFDataRef)d) : NULL;
        if (cert) [out addObject:CFBridgingRelease(cert)];
    }
    return known = out;
}

// ------------------------------------------------------------ voice

// Apple's voices, without the joke ones.
- (NSArray *)voices {
    if (voiceList) return voiceList;
    NSSet *jokes = [NSSet setWithArray:[@"Albert,Bad News,Bahh,Bells,Boing,Bubbles,Cellos,Deranged,Good News,Hysterical,Jester,Organ,Pipe Organ,Superstar,Trinoids,Whisper,Wobble,Zarvox,Fred,Junior,Ralph,Kathy,Princess,Bruce,Agnes" componentsSeparatedByString:@","]];
    NSMutableArray *out = [NSMutableArray array];
    for (NSString *v in NSSpeechSynthesizer.availableVoices) {
        NSDictionary *a = [NSSpeechSynthesizer attributesForVoice:v];
        NSString *name = a[NSVoiceName], *locale = a[NSVoiceLocaleIdentifier] ?: @"";
        if (!name || [jokes containsObject:name] || [v containsString:@".eloquence."]) continue;
        NSString *lang = [NSLocale.currentLocale displayNameForKey:NSLocaleIdentifier value:locale] ?: locale;
        int rank = [v containsString:@"premium"] ? 4 : [v containsString:@"enhanced"] ? 3 : 0;
        if ([a[NSVoiceGender] isEqual:NSVoiceGenderFemale]) rank += 10;
        if ([@[@"Samantha", @"Ava", @"Zoe", @"Allison", @"Audrey", @"Amelie", @"Amélie"] containsObject:[name componentsSeparatedByString:@" "].firstObject]) rank += 2;
        [out addObject:@{@"id": v, @"name": name, @"lang": lang, @"code": [locale componentsSeparatedByCharactersInSet:[NSCharacterSet characterSetWithCharactersInString:@"_-"]].firstObject, @"rank": @(rank)}];
    }
    [out sortUsingDescriptors:@[[NSSortDescriptor sortDescriptorWithKey:@"lang" ascending:YES], [NSSortDescriptor sortDescriptorWithKey:@"name" ascending:YES]]];
    return voiceList = out;
}
- (NSString *)voicesJSON { return [[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:[self voices] options:0 error:nil] encoding:NSUTF8StringEncoding]; }

// The chosen voice, unless the text is in a language it does not speak and there is one that does.
- (NSString *)voiceFor:(NSString *)text chosen:(NSString *)chosen {
    NSString *lang = text.length > 24 ? CFBridgingRelease(CFStringTokenizerCopyBestStringLanguage((__bridge CFStringRef)text, CFRangeMake(0, MIN(text.length, 400)))) : nil;
    NSDictionary *mine = nil, *best = nil, *english = nil;
    for (NSDictionary *v in [self voices]) {
        if ([v[@"id"] isEqual:chosen]) mine = v;
        if ([v[@"code"] isEqual:lang] && [v[@"rank"] intValue] > (best ? [best[@"rank"] intValue] : -1)) best = v;
        if ([v[@"code"] isEqual:@"en"] && [v[@"rank"] intValue] > (english ? [english[@"rank"] intValue] : -1)) english = v;
    }
    if (mine && (!lang || !best || [mine[@"code"] isEqual:lang])) return mine[@"id"];
    return (best ?: english ?: mine)[@"id"];
}
- (void)speak:(NSString *)ident text:(NSString *)text voice:(NSString *)chosen rate:(double)rate {
    [self hush];
    voiceList = nil;  // a voice may have been downloaded meanwhile
    NSString *v = [ident isEqualToString:@"sample"] && chosen.length ? chosen : [self voiceFor:text chosen:chosen];
    voice = [[NSSpeechSynthesizer alloc] initWithVoice:v] ?: [[NSSpeechSynthesizer alloc] initWithVoice:nil];
    voice.delegate = self;
    voice.rate = rate;
    voiceID = ident;
    if (![voice startSpeakingString:text]) [self quiet];
}
- (void)hush { if (!voice) return; NSSpeechSynthesizer *v = voice; v.delegate = nil; [self quiet]; [v stopSpeaking]; }
- (void)quiet {
    NSString *was = voiceID;
    voice = nil; voiceID = nil;
    if (was) dispatch_async(dispatch_get_main_queue(), ^{ [self->brain invokeMethod:@"spoke" withArguments:@[was]]; });
}
- (void)speechSynthesizer:(NSSpeechSynthesizer *)s didFinishSpeaking:(BOOL)yes { if (s == voice) [self quiet]; }

// ------------------------------------------------------------ notifications

- (void)notify:(NSString *)title text:(NSString *)text {
    if (@available(macOS 10.14, *)) {
        UNUserNotificationCenter *n = UNUserNotificationCenter.currentNotificationCenter;
        [n requestAuthorizationWithOptions:UNAuthorizationOptionAlert | UNAuthorizationOptionSound completionHandler:^(BOOL yes, NSError *e) {
            if (!yes) { if (e) dispatch_async(dispatch_get_main_queue(), ^{ [self oldNotify:title text:text]; }); return; }
            UNMutableNotificationContent *c = [[UNMutableNotificationContent alloc] init];
            c.title = title; c.body = text;
            [n addNotificationRequest:[UNNotificationRequest requestWithIdentifier:NSUUID.UUID.UUIDString content:c trigger:nil] withCompletionHandler:nil];
        }];
    } else [self oldNotify:title text:text];
}
- (void)oldNotify:(NSString *)title text:(NSString *)text {
    NSUserNotification *n = [[NSUserNotification alloc] init];
    n.title = title; n.informativeText = text;
    [NSUserNotificationCenter.defaultUserNotificationCenter deliverNotification:n];
}
- (void)userNotificationCenter:(NSUserNotificationCenter *)c didActivateNotification:(NSUserNotification *)n { [c removeDeliveredNotification:n]; [self showWindow:nil]; }
- (BOOL)userNotificationCenter:(NSUserNotificationCenter *)c shouldPresentNotification:(NSUserNotification *)n { return YES; }
- (void)userNotificationCenter:(UNUserNotificationCenter *)c didReceiveNotificationResponse:(UNNotificationResponse *)r withCompletionHandler:(void (^)(void))done API_AVAILABLE(macos(10.14)) {
    dispatch_async(dispatch_get_main_queue(), ^{ [self showWindow:nil]; done(); });
}
- (void)userNotificationCenter:(UNUserNotificationCenter *)c willPresentNotification:(UNNotification *)n withCompletionHandler:(void (^)(UNNotificationPresentationOptions))done API_AVAILABLE(macos(10.14)) {
    done(UNNotificationPresentationOptionAlert);
}

#ifdef MAYA_TEST
// Only in the build that the tests use: runs the JavaScript found in MAYA_HOME/do.js inside the window.
- (void)testStep:(NSTimer *)t {
    NSString *p = [self path:@"do.js"], *code = [NSString stringWithContentsOfFile:p encoding:NSUTF8StringEncoding error:nil];
    if (!code || !loaded) return;
    [NSFileManager.defaultManager removeItemAtPath:p error:nil];
    [web evaluateJavaScript:code completionHandler:^(id r, NSError *e) {
        [[NSString stringWithFormat:@"%@", e ? e.userInfo : r] writeToFile:[self path:@"did.txt"] atomically:YES encoding:NSUTF8StringEncoding error:nil];
    }];
}
#endif
@end

int main(void) {
    @autoreleasepool {
        NSApplication *app = NSApplication.sharedApplication;
        static Maya *maya;
        maya = [[Maya alloc] init];
        app.delegate = maya;
        [app run];
    }
    return 0;
}
