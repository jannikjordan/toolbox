# EFF large wordlist

- Source: https://www.eff.org/files/2016/07/18/eff_large_wordlist.txt (7776 words for five dice). Copied from the identical list in the npm package `diceware-wordlist-en-eff` 1.0.1 and checked word for word against the copy in `ulif/diceware`.
- Copyright 2016 Electronic Frontier Foundation (Joseph Bonneau and EFF).
- Licence: Creative Commons Attribution 3.0 United States (CC BY 3.0 US), per eff.org/copyright as cited in the `ulif/diceware` COPYRIGHT file. https://creativecommons.org/licenses/by/3.0/us/
- Change: wrapped in a plain script that sets `window.ToolboxWordlists.effLarge` (an array of the words in list order). Dice numbers removed.
- Used by: `src/tools/passphrase`.
