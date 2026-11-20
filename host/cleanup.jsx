/*
@title        Cleanup (host)
@author       La Gia Huy
@since        2026-10-30
@updated      2026-11-20
@about        Reduces and organizes an After Effects project into standard folders. Strips the
              number suffix from solid names ("Black Solid 2" -> "Black Solid") before consolidating,
              so identical solids merge; layer names in comps are kept. With
              `keepSelection`, the selected items and folders (and everything inside them) stay untouched.
              Ported from OCD_v0.3.2.jsx. The Yes/No confirm is replaced by the `reduce` argument.
*/

(function (MT) {
    var U = MT.util;
    var C = MT.cleanup = {};

    var FOLDER_RENDER_COMP = "01 Render Comp";
    var FOLDER_PRECOMP = "02 Pre-comp";
    var FOLDER_FOOTAGE = "Footage";
    var FOLDER_SOLID = "Solid";
    var FOLDER_PLACEHOLDER = "Placeholder";
    var FOLDER_TEMP = "tmp";

    // Keep selection in place, keyed by item id. Protected: the selected items and everything
    // inside the selected folders; never moved or removed. Kept folders: the folders that contain
    // protected items; they stay where they are, but their other contents are organized.
    var protectedIds = {};
    var keptFolderIds = {};

    C.run = function (reduce, keepSelection) {
        if (!app.project) {
            return U.fail(U.MSG_NO_PROJECT);
        }

        var selectedItems = getSelectedItems();
        if (reduce && selectedItems.length === 0) {
            return U.fail("Please select at least one item to reduce the project.");
        }
        if (keepSelection && selectedItems.length === 0) {
            return U.fail("Select the folders or items to keep in place, or turn off \"Keep selection in place\".");
        }

        app.beginUndoGroup("Project Cleanup");
        try {
            if (reduce) {
                reduceProjectToSelectedItems(selectedItems);
            }

            protectedIds = {};
            keptFolderIds = {};
            if (keepSelection) {
                markKeptItems(selectedItems);
            }

            stripSolidNumberSuffixes();
            app.project.consolidateFootage();
            if (keepSelection) {
                removeUnusedFootageExceptProtected();
            } else {
                app.project.removeUnusedFootage();
            }
            organizeProject();
        } finally {
            protectedIds = {};
            keptFolderIds = {};
            app.endUndoGroup();
        }

        return U.ok((reduce ? "Project reduced and organized." : "Project organized.") +
            (keepSelection ? " Selection kept in place." : ""));
    };

    function markKeptItems(selectedItems) {
        var rootId = app.project.rootFolder.id;
        var selectedIds = {};
        var item;
        var folder;
        var i;

        for (i = 0; i < selectedItems.length; i++) {
            selectedIds[selectedItems[i].id] = true;
        }

        // An item is protected when it, or any folder above it, is selected.
        for (i = 1; i <= app.project.numItems; i++) {
            item = app.project.item(i);
            folder = item;
            while (folder && folder.id !== rootId) {
                if (selectedIds[folder.id]) {
                    protectedIds[item.id] = true;
                    break;
                }
                folder = folder.parentFolder;
            }
        }

        for (i = 1; i <= app.project.numItems; i++) {
            item = app.project.item(i);
            if (!protectedIds[item.id]) {
                continue;
            }
            folder = item.parentFolder;
            while (folder && folder.id !== rootId && !protectedIds[folder.id]) {
                keptFolderIds[folder.id] = true;
                folder = folder.parentFolder;
            }
        }
    }

    function isProtected(item) {
        return protectedIds[item.id] === true;
    }

    function isKeptFolder(item) {
        return protectedIds[item.id] === true || keptFolderIds[item.id] === true;
    }

    function withoutProtected(items) {
        var result = [];

        for (var i = 0; i < items.length; i++) {
            if (!isProtected(items[i])) {
                result[result.length] = items[i];
            }
        }

        return result;
    }

    // "Black Solid 3", "Adjustment Layer 2", "Null 1" -> "Black Solid", "Adjustment Layer", "Null",
    // so Consolidate All Footage can merge solids that only differ by their number suffix.
    function stripSolidNumberSuffixes() {
        var item;
        var newName;

        for (var i = 1; i <= app.project.numItems; i++) {
            item = app.project.item(i);
            if (!isSolid(item) || isProtected(item)) {
                continue;
            }
            newName = String(item.name).replace(/\s+\d+$/, "");
            if (newName === "" || newName === item.name) {
                continue;
            }
            lockLayerNames(item);
            try {
                item.name = newName;
            } catch (e) {
            }
        }
    }

    // A layer without a custom name shows its source's name, so renaming the solid would rename
    // the layer too and break expressions such as thisComp.layer("Null 1"). Give those layers
    // their current name explicitly first.
    function lockLayerNames(source) {
        var comps = source.usedIn;
        var comp;
        var layer;
        var i;
        var j;

        for (i = 0; i < comps.length; i++) {
            comp = comps[i];
            for (j = 1; j <= comp.numLayers; j++) {
                layer = comp.layer(j);
                try {
                    if (layer.source && layer.source.id === source.id && !layer.isNameSet) {
                        layer.name = layer.name;
                    }
                } catch (e) {
                }
            }
        }
    }

    // Same as Project > Remove Unused Footage, but leaves protected footage alone.
    function removeUnusedFootageExceptProtected() {
        var item;

        for (var i = app.project.numItems; i >= 1; i--) {
            item = app.project.item(i);
            if (item instanceof FootageItem && !isProtected(item) && item.usedIn.length === 0) {
                try {
                    item.remove();
                } catch (e) {
                }
            }
        }
    }

    // Reuses a kept root-level folder with this name (e.g. a selected "01 Render Comp"),
    // otherwise creates the folder.
    function getOrAddFolder(name) {
        var rootId = app.project.rootFolder.id;
        var item;

        for (var i = 1; i <= app.project.numItems; i++) {
            item = app.project.item(i);
            if (item instanceof FolderItem && item.name === name &&
                    item.parentFolder.id === rootId && isKeptFolder(item)) {
                return item;
            }
        }

        return app.project.items.addFolder(name);
    }

    function reduceProjectToSelectedItems(selectedItems) {
        var keepItems = collectDependencies(selectedItems);

        for (var i = app.project.numItems; i >= 1; i--) {
            var item = app.project.item(i);
            if (!U.isInArray(item, keepItems)) {
                try {
                    item.remove();
                } catch (removeErr) {
                }
            }
        }
    }

    function organizeProject() {
        var renderCompFolder = getOrAddFolder(FOLDER_RENDER_COMP);
        var precompFolder = getOrAddFolder(FOLDER_PRECOMP);
        var footageFolder = getOrAddFolder(FOLDER_FOOTAGE);
        var solidFolder = getOrAddFolder(FOLDER_SOLID);
        var tempFolder = app.project.items.addFolder(FOLDER_TEMP);

        var comps = withoutProtected(getProjectItemsByKind("comp"));
        var precomps = withoutProtected(getPrecomps());
        var footage = withoutProtected(getProjectItemsByKind("footage"));
        var solids = withoutProtected(getSolids());
        var placeholders = withoutProtected(getPlaceholders());
        var existingFolders = getProjectItemsByKind("folder");
        var i;

        // Kept folders stay where they are instead of going to tmp (which is deleted at the end).
        for (i = existingFolders.length - 1; i >= 0; i--) {
            if (isKeptFolder(existingFolders[i])) {
                existingFolders.splice(i, 1);
            }
        }

        removeItemFromArray(existingFolders, renderCompFolder);
        removeItemFromArray(existingFolders, precompFolder);
        removeItemFromArray(existingFolders, footageFolder);
        removeItemFromArray(existingFolders, solidFolder);
        removeItemFromArray(existingFolders, tempFolder);

        moveItemsToFolder(existingFolders, tempFolder);
        moveItemsToFolder(comps, renderCompFolder);
        moveItemsToFolder(precomps, precompFolder);
        moveItemsToFolder(footage, footageFolder);
        moveItemsToFolder(solids, solidFolder);

        createExtensionFolders(footageFolder);

        if (placeholders.length > 0) {
            var placeholderFolder = app.project.items.addFolder(FOLDER_PLACEHOLDER);
            placeholderFolder.parentFolder = footageFolder;
            moveItemsToFolder(placeholders, placeholderFolder);
        }

        try {
            tempFolder.remove();
        } catch (e) {
        }
    }

    function getProjectItemsByKind(kind) {
        var result = [];

        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);

            if (kind === "comp" && item instanceof CompItem) {
                result[result.length] = item;
            } else if (kind === "folder" && item instanceof FolderItem) {
                result[result.length] = item;
            } else if (kind === "footage" && item instanceof FootageItem) {
                result[result.length] = item;
            }
        }

        return result;
    }

    function getSelectedItems() {
        var selectedItems = [];

        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (item.selected) {
                selectedItems[selectedItems.length] = item;
            }
        }

        return selectedItems;
    }

    function getPrecomps() {
        var result = [];

        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (item instanceof CompItem && item.usedIn && item.usedIn.length > 0) {
                result[result.length] = item;
            }
        }

        return result;
    }

    function getSolids() {
        var result = [];

        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (isSolid(item)) {
                result[result.length] = item;
            }
        }

        return result;
    }

    function getPlaceholders() {
        var result = [];

        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (item instanceof FootageItem && item.name === FOLDER_PLACEHOLDER) {
                result[result.length] = item;
            }
        }

        return result;
    }

    function createExtensionFolders(parentFolder) {
        var extensions = getAllFootageExtensions();

        for (var i = 0; i < extensions.length; i++) {
            var extensionFolder = app.project.items.addFolder(extensions[i]);
            var items = getFootageByExtension(extensions[i]);

            moveItemsToFolder(items, extensionFolder);
            extensionFolder.parentFolder = parentFolder;
        }
    }

    function getAllFootageExtensions() {
        var extensions = [];

        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (item instanceof FootageItem && !isSolid(item) && !isProtected(item)) {
                var extension = getFileExtension(item.name);
                if (extension && !U.isInArray(extension, extensions)) {
                    extensions[extensions.length] = extension;
                }
            }
        }

        extensions.sort();
        return extensions;
    }

    function getFootageByExtension(extension) {
        var result = [];

        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (item instanceof FootageItem && !isSolid(item) && !isProtected(item) &&
                    getFileExtension(item.name) === extension) {
                result[result.length] = item;
            }
        }

        return result;
    }

    function getFileExtension(itemName) {
        var parts = String(itemName).split(".");
        if (parts.length < 2) {
            return null;
        }

        return parts[parts.length - 1].toLowerCase();
    }

    function isSolid(item) {
        try {
            return !!(item instanceof FootageItem && item.mainSource && item.mainSource.color);
        } catch (e) {
            return false;
        }
    }

    function moveItemsToFolder(items, parentFolder) {
        if (!items) {
            return;
        }

        for (var i = 0; i < items.length; i++) {
            try {
                if (items[i] && items[i] !== parentFolder) {
                    items[i].parentFolder = parentFolder;
                }
            } catch (e) {
            }
        }
    }

    function collectDependencies(items) {
        var dependencies = [];

        for (var i = 0; i < items.length; i++) {
            collectItemAndDependencies(items[i], dependencies);
        }

        return dependencies;
    }

    function collectItemAndDependencies(item, dependencies) {
        if (!isValidProjectItem(item) || U.isInArray(item, dependencies)) {
            return;
        }

        dependencies[dependencies.length] = item;

        if (item.parentFolder && item.parentFolder !== app.project.rootFolder) {
            collectParentFolders(item.parentFolder, dependencies);
        }

        if (item instanceof FolderItem) {
            collectFolderContents(item, dependencies);
        } else if (item instanceof CompItem) {
            collectCompLayerSources(item, dependencies);
        }
    }

    function collectParentFolders(folder, dependencies) {
        while (folder && folder !== app.project.rootFolder) {
            if (!U.isInArray(folder, dependencies)) {
                dependencies[dependencies.length] = folder;
            }
            folder = folder.parentFolder;
        }
    }

    function collectFolderContents(folder, dependencies) {
        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (item.parentFolder === folder) {
                collectItemAndDependencies(item, dependencies);
            }
        }
    }

    function collectCompLayerSources(comp, dependencies) {
        for (var i = 1; i <= comp.numLayers; i++) {
            try {
                var layer = comp.layer(i);
                if (layer && layer.source) {
                    collectItemAndDependencies(layer.source, dependencies);
                }
            } catch (e) {
            }
        }
    }

    function isValidProjectItem(item) {
        try {
            return item && item.id !== undefined && item.parentFolder !== undefined;
        } catch (e) {
            return false;
        }
    }

    function removeItemFromArray(items, itemToRemove) {
        for (var i = items.length - 1; i >= 0; i--) {
            if (items[i] === itemToRemove) {
                items.splice(i, 1);
            }
        }
    }
})($.global.MT);
