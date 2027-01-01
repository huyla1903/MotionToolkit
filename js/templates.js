/*
@title        MotionToolkit comp templates
@author       La Gia Huy
@since        2027-01-01
@updated      2027-01-01
@about        Formats offered by New comp (Comp tab). Each zone is the safe area as a clockwise
              outline in pixels of the format's size. Platforms change their overlays: check the
              source before updating a zone. Sources were read on 2027-01-01.
*/
window.COMP_TEMPLATES = (function () {
    "use strict";

    var GENERAL = "no published zone, general 5% margin";
    var TEAM = "social template, same as Adapt";
    var GOOGLE = "Google Ads overlay";        // support.google.com/google-ads/answer/13547298
    var META = "Meta ads guide";              // facebook.com/business/ads-guide
    var TIKTOK = "third-party measurement of TikTok's template"; // manypixels.co, tiktok-ad-specs
    var PINTEREST = "Pinterest, Idea ads";    // help.pinterest.com, pinterest-product-specs
    var SNAPCHAT = "third-party guide";       // adkit.so/tools/safe-zones/snapchat

    // Rectangle from the margins on each side.
    function inset(w, h, top, right, bottom, left) {
        return [[left, top], [w - right, top], [w - right, h - bottom], [left, h - bottom]];
    }

    function format(name, w, h, zone, source) {
        return { format: name, w: w, h: h, zone: zone, source: source };
    }

    // 5% of the short side on every edge.
    function general(name, w, h) {
        var m = Math.round(Math.min(w, h) * 0.05);
        return format(name, w, h, inset(w, h, m, m, m, m), GENERAL);
    }

    // Keep in step with SAFE_9X16 in host/adapt.jsx.
    function team9x16() {
        return format("9x16", 1080, 1920,
            [[125, 269], [955, 269], [955, 395], [830, 395], [830, 1170], [125, 1170]], TEAM);
    }

    // Measured from Google's transparent overlay PNGs.
    function google() {
        return [
            format("16x9", 1920, 1080, [[38, 183], [496, 183], [496, 38], [1444, 38], [1444, 133],
                [1758, 133], [1758, 693], [38, 693]], GOOGLE),
            format("1x1", 1080, 1080, [[48, 48], [534, 48], [534, 105], [979, 105], [979, 690], [48, 690]], GOOGLE),
            format("9x16", 1080, 1920, inset(1080, 1920, 288, 192, 672, 48), GOOGLE)
        ];
    }

    return [
        { id: "some", label: "SoMe", token: "SoMe", formats: [
            general("1x1", 1080, 1080),
            general("4x5", 1080, 1350),
            team9x16(),
            general("16x9", 1920, 1080)
        ] },
        { id: "meta", label: "Paid Media (Meta)", token: "Meta", formats: [
            general("1x1", 1080, 1080),
            general("4x5", 1080, 1350),
            // 14% top, 35% bottom, 6% sides
            format("9x16", 1080, 1920, inset(1080, 1920, 268.8, 64.8, 672, 64.8), META)
        ] },
        { id: "pmax", label: "Google Performance Max", token: "PMax", formats: google() },
        { id: "youtube", label: "YouTube", token: "YouTube", formats: google() },
        { id: "tiktok", label: "TikTok", token: "TikTok", formats: [
            // The button column takes 180 px on the right from y 840 down.
            format("9x16", 1080, 1920, [[120, 240], [960, 240], [960, 840], [900, 840], [900, 1260], [120, 1260]], TIKTOK),
            // Measured at 640x640 and 960x540 without a top margin: 5% is used there.
            format("1x1", 1080, 1080, inset(1080, 1080, 54, 236, 329, 101), TIKTOK),
            format("16x9", 1920, 1080, inset(1920, 1080, 54, 420, 156, 200), TIKTOK)
        ] },
        { id: "linkedin", label: "LinkedIn", token: "LinkedIn", formats: [
            general("1x1", 1080, 1080),
            general("4x5", 1080, 1350),
            general("16x9", 1920, 1080),
            general("9x16", 1080, 1920)
        ] },
        { id: "pinterest", label: "Pinterest", token: "Pinterest", formats: [
            general("2x3", 1000, 1500),
            general("1x1", 1080, 1080),
            general("4x5", 1080, 1350),
            format("9x16", 1080, 1920, inset(1080, 1920, 270, 195, 440, 65), PINTEREST)
        ] },
        { id: "snapchat", label: "Snapchat", token: "Snapchat", formats: [
            format("9x16", 1080, 1920, [[65, 192], [1015, 192], [1015, 1056], [918, 1056], [918, 1248], [65, 1248]], SNAPCHAT)
        ] },
        { id: "x", label: "X (Twitter)", token: "X", formats: [
            general("16x9", 1920, 1080),
            general("1x1", 1080, 1080)
        ] },
        { id: "screens", label: "Digital screens (DOOH)", token: "DOOH", formats: [
            general("16x9", 1920, 1080),
            general("9x16", 1080, 1920)
        ] }
    ];
})();
