/*
@title        Client Essentials (host)
@about        Opens client folders in Explorer / Finder. Folder lists live in js/config.js.
*/

(function (MT) {
    var U = MT.util;
    var C = MT.clientEssentials = {};

    function quoteForShell(value) {
        return "\"" + String(value).replace(/"/g, "\\\"") + "\"";
    }

    C.openFolder = function (path) {
        var folder = Folder(path);
        if (!folder.exists) {
            return U.fail("Folder not found:\n" + path);
        }

        var cmd = ($.os.toLowerCase().indexOf("windows") !== -1)
            ? "explorer.exe " + quoteForShell(folder.fsName)
            : "open " + quoteForShell(folder.fsName);

        system.callSystem(cmd);
        return U.ok("Opened " + folder.fsName);
    };
})($.global.MT);
