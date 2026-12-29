"""The keyboards one can choose. `mac` is Apple's own arrangement."""
import subprocess, pathlib
STORE = pathlib.Path('/var/lib/maya/keyboard')
LIST = [['fr mac', 'French, Apple'], ['fr', 'French, PC'], ['us mac', 'American, Apple'], ['us', 'American, PC'], ['us intl', 'American, with accents'], ['gb mac', 'British, Apple'], ['gb', 'British, PC'],
        ['ch fr_mac', 'Swiss French, Apple'], ['ch fr', 'Swiss French, PC'], ['be', 'Belgian'], ['ca', 'Canadian French'], ['de mac', 'German, Apple'], ['de', 'German, PC'], ['es', 'Spanish'], ['it mac', 'Italian, Apple'], ['pt mac', 'Portuguese, Apple'], ['mg', 'Malagasy']]
# what El Capitan calls its keyboards
MACOS = {'French': 'fr mac', 'French - numerical': 'fr mac', 'ABC - AZERTY': 'fr mac', 'French PC': 'fr', 'U.S.': 'us mac', 'US': 'us mac', 'ABC': 'us mac', 'USInternational-PC': 'us intl', 'US Extended': 'us mac', 'British': 'gb mac',
         'Swiss French': 'ch fr_mac', 'Belgian': 'be', 'Canadian French - CSA': 'ca', 'Canadian - CSA': 'ca', 'German': 'de mac', 'Spanish': 'es', 'Spanish - ISO': 'es', 'Italian': 'it mac', 'Italian - Pro': 'it mac', 'Portuguese': 'pt mac'}
def now():
    try: n = STORE.read_text().strip()
    except OSError: n = ''
    return n if any(n == x[0] for x in LIST) else 'us mac'
def use(name, store=True):
    """The Command key works as Ctrl, so that copy, paste and save are where a Mac has them."""
    if not any(name == x[0] for x in LIST): return
    layout, _, variant = name.partition(' ')
    subprocess.run(['setxkbmap', '-layout', layout, '-variant', variant, '-model', 'pc105', '-option', '', '-option', 'altwin:ctrl_win'], check=False)
    if store:
        with open(STORE, 'w') as f: f.write(name)
