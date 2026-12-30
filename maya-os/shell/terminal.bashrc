# The shell in Maya OS's Terminal. What you put in ~/.bashrc counts too.
[ -r /etc/bash.bashrc ] && . /etc/bash.bashrc
[ -r ~/.bashrc ] && . ~/.bashrc
PATH="/usr/lib/maya/terminal-bin:$HOME/.local/bin:$PATH"
PS1='\[\e]0;\w\a\]\[\e[1;36m\]\w\[\e[0m\] \$ '
alias ls='ls --color=auto' grep='grep --color=auto'
HISTCONTROL=ignoreboth HISTSIZE=5000 HISTFILESIZE=5000; shopt -s histappend checkwinsize
printf '\e[1mTerminal\e[0m  Your files are here; try \e[36mls\e[0m. \e[36mexit\e[0m closes the window.\n'
printf 'To install a program: \e[36msudo apt update\e[0m, then \e[36msudo apt install\e[0m and its name.\nsudo asks for your start-up password.\n'
df --output=avail -B1M / 2>/dev/null | tail -1 | { read -r n && printf 'There is room for %s MB of programs. Leave 500 MB of it for updates.\n\n' "$n"; }
