#!/bin/zsh
# Use Stream Deck's own runtime, even on Macs without a system Node installation.
setopt numericglobsort
for runtime in "$HOME/Library/Application Support/com.elgato.StreamDeck/NodeJS"/*/node(NOn) "${commands[node]}"; do
  if [[ -x "$runtime" ]] && "$runtime" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)' 2>/dev/null; then
    exec "$runtime" "${0:A:h}/usage-agent.mjs" "$@"
  fi
done
print -u2 'Start Stream Deck with DeckMeter installed or install Node.js 24 or later.'
exit 1
