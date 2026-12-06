"use strict";
// ABYS yalnız NSIS hedefiyle paketlenir. Squirrel.Windows hedefi bilerek devre dışıdır.
class SquirrelWindowsTargetDisabled {
  constructor() {
    throw new Error(
      "ABYS: Squirrel.Windows hedefi devre dışı; package.json build.win.target yalnız 'nsis' olmalı.",
    );
  }
}
module.exports = SquirrelWindowsTargetDisabled;
module.exports.default = SquirrelWindowsTargetDisabled;
