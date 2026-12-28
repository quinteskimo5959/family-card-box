# Family card box

A family trading card tracker and deck builder. It runs as a plain web page, so GitHub Pages can host it with nothing to install.

- `index.html`: the app
- `store.js`: saves cards on each device
- `scan.js` and `match.js`: read a card with the camera and find it
- The Help page is the `manual` template in `index.html`. Update it whenever the app changes
- `data/legal.json`: which cards the Standard tournament format allows. Rebuild it when the rules rotate
- `data/`: card details by set. Files starting with `ja-` (Japanese) and `tw-` or `cn-` (Chinese) carry the English wording of the matching English card where there is one

Card details come from [pokemon-tcg-data](https://github.com/PokemonTCG/pokemon-tcg-data) and [TCGdex](https://github.com/tcgdex/cards-database). Mainland Chinese card details and pictures are read by each device directly from [PTCG-CHS-Datasets](https://github.com/duanxr/PTCG-CHS-Datasets), which allows non-commercial use but not redistribution, so nothing from it is copied into this repository. `data/cn-links.json` holds only links from its card ids to matching English cards. The app checks once a day that this list is still there and shows a pop-up if it is not. Prices come from the TCGdex API. Card reading uses [Tesseract.js](https://github.com/naptha/tesseract.js) and happens on the device. Card pictures load from images.pokemontcg.io, images.scrydex.com and assets.tcgdex.net and are not stored here.

This is an unofficial family project. It is not affiliated with or endorsed by Nintendo, Creatures, GAME FREAK or The Pokémon Company.
