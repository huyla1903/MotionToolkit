/*
@title        MotionToolkit util
@author       La Gia Huy
@since        2026-09-25
@updated      2026-12-02
@about        Shared helpers: result objects, JSON serialisation, common lookups, "Bypass" marker check.
*/

(function (MT) {
    var U = MT.util = {};

    U.MSG_NO_COMP = "Select a composition first.";
    U.MSG_NO_PROJECT = "Please open a project first.";

    U.ok = function (message, data) {
        return { ok: true, message: message, data: data === undefined ? null : data };
    };

    U.warn = function (message, data) {
        return { ok: true, warn: true, message: message, data: data === undefined ? null : data };
    };

    U.fail = function (message) {
        return { ok: false, message: message, data: null };
    };

    // Escapes everything outside printable ASCII so the result survives the CEP bridge intact.
    function quote(value) {
        var s = String(value);
        var out = "\"";

        for (var i = 0; i < s.length; i++) {
            var ch = s.charAt(i);
            var code = s.charCodeAt(i);

            if (ch === "\"") {
                out += "\\\"";
            } else if (ch === "\\") {
                out += "\\\\";
            } else if (ch === "\n") {
                out += "\\n";
            } else if (ch === "\r") {
                out += "\\r";
            } else if (ch === "\t") {
                out += "\\t";
            } else if (code < 32 || code > 126) {
                var hex = code.toString(16);
                while (hex.length < 4) {
                    hex = "0" + hex;
                }
                out += "\\u" + hex;
            } else {
                out += ch;
            }
        }

        return out + "\"";
    }

    U.toJSON = function (value) {
        var parts = [];
        var i;

        if (value === null || value === undefined) {
            return "null";
        }

        switch (typeof value) {
            case "string":
                return quote(value);
            case "number":
                return isFinite(value) ? String(value) : "null";
            case "boolean":
                return value ? "true" : "false";
        }

        if (value instanceof Array) {
            for (i = 0; i < value.length; i++) {
                parts[parts.length] = U.toJSON(value[i]);
            }
            return "[" + parts.join(",") + "]";
        }

        if (typeof value === "object") {
            for (var key in value) {
                if (value.hasOwnProperty(key)) {
                    parts[parts.length] = quote(key) + ":" + U.toJSON(value[key]);
                }
            }
            return "{" + parts.join(",") + "}";
        }

        return "null";
    };

    U.getActiveComp = function () {
        var comp = app.project ? app.project.activeItem : null;
        return (comp instanceof CompItem) ? comp : null;
    };

    U.isInArray = function (value, values) {
        for (var i = 0; i < values.length; i++) {
            if (values[i] === value) {
                return true;
            }
        }

        return false;
    };

    // True when the layer has a layer marker whose comment contains the word "Bypass" (any case).
    // Auto Scale and Adapt leave such layers untouched.
    U.isBypassed = function (layer) {
        var markers, k;
        try {
            markers = layer.property("ADBE Marker");
            for (k = 1; markers && k <= markers.numKeys; k++) {
                if (/(^|[^a-z])bypass([^a-z]|$)/i.test(markers.keyValue(k).comment)) {
                    return true;
                }
            }
        } catch (e) {
        }
        return false;
    };
})($.global.MT);
