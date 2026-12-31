local _P = game:GetService("Players").LocalPlayer
local _BASE = _G
local _ENV = _BASE

local _TYPE = type
local _PCALL = pcall
local _ISL = islclosure or is_l_closure
local _RAW = getrawmetatable
local _DEBUG = (type(debug) == "table" and debug.getinfo) or getinfo

local _ACTIVE = true
local _TRIPPED = false
local _WATCH = {}
local _BASE_MT = {}

pcall(function()
    if type(getgenv) == "function" then
        local _E = getgenv()
        if _TYPE(_E) == "table" then
            _ENV = _E
        end
    end
end)

local function _GET(_K)
    local _OK, _V = _PCALL(function()
        return _ENV[_K]
    end)

    if _OK and _V ~= nil then
        return _V
    end

    return _BASE[_K]
end

local function _CLOSURE_KIND(_F)
    if _TYPE(_F) ~= "function" then
        return nil
    end

    if _TYPE(_ISL) == "function" then
        local _OK, _V = _PCALL(_ISL, _F)
        if _OK and _V == true then
            return "Lua"
        end
    end

    if _TYPE(_DEBUG) == "function" then
        local _OK, _V = _PCALL(_DEBUG, _F)

        if _OK and _TYPE(_V) == "table" then
            return _V.what
        end
    end

    return nil
end

local function _SNAP(_NAME, _GETTER)
    local _OK, _VALUE = _PCALL(_GETTER)

    if _OK and _TYPE(_VALUE) == "function" then
        _WATCH[#_WATCH + 1] = {
            name = _NAME,
            getter = _GETTER,
            original = _VALUE
        }
    end
end

local function _CHECK_GLOBALS()
    local _FLAGS = {
        "hookRequest",
        "_XbSnifferLoaded",
        "S_S_Imported",
        "isCapturing",
        "HttpSpyLoaded",
        "HTTPSPY_LOADED",
        "HttpLoggerLoaded",
        "RequestSpyLoaded",
        "RequestCaptureLoaded",
        "_httpSpyLoaded",
        "_requestSpyLoaded"
    }

    for _, _K in ipairs(_FLAGS) do
        local _V = _GET(_K)

        if _V ~= nil and _V ~= false then
            return true
        end
    end

    local _GROUP = {
        "saveResponse",
        "updateStatus",
        "syncRecordsWithFiles"
    }

    local _COUNT = 0

    for _, _K in ipairs(_GROUP) do
        if _TYPE(_GET(_K)) == "function" then
            _COUNT += 1
        end
    end

    return _COUNT >= 2
end

local function _CHECK_GUI()
    local _NAMES = {
        capturecodepreviewwindow = true,
        httpspy = true,
        httpspygui = true,
        httpspywindow = true,
        requestspy = true,
        requestspygui = true,
        requestspywindow = true,
        httpcapture = true,
        httpcapturewindow = true,
        requestcapture = true,
        httplogger = true,
        requestlogger = true,
        xbsniffer = true,
        networkspy = true,
        httpsniffer = true
    }

    local _OK, _LIST = _PCALL(function()
        return game:GetService("CoreGui"):GetDescendants()
    end)

    if not _OK or _TYPE(_LIST) ~= "table" then
        return false
    end

    for _, _OBJECT in ipairs(_LIST) do
        local _NAME = _OBJECT.Name

        if _TYPE(_NAME) == "string" then
            local _NORMALIZED = string.lower(_NAME):gsub("[^%w]", "")

            if _NAMES[_NORMALIZED] then
                return true
            end
        end
    end

    return false
end

local function _CHECK_CLOSURES()
    local _HTTP_OK, _HTTP = _PCALL(function()
        return game.HttpGet
    end)

    if _HTTP_OK and _CLOSURE_KIND(_HTTP) == "Lua" then
        return true
    end

    local _LS = _GET("loadstring")
    if _CLOSURE_KIND(_LS) == "Lua" then
        return true
    end

    return false
end

local function _CHECK_METATABLE()
    if _TYPE(_RAW) ~= "function" then
        return false
    end

    local _OK, _MT = _PCALL(_RAW, game)

    if not _OK or _TYPE(_MT) ~= "table" then
        return false
    end

    local _METHODS = {
        "__namecall",
        "__index",
        "__newindex"
    }

    for _, _K in ipairs(_METHODS) do
        local _F = _MT[_K]

        if _TYPE(_F) == "function" and _CLOSURE_KIND(_F) == "Lua" then
            return true
        end

        local _ORIGINAL = _BASE_MT[_K]
        if _ORIGINAL and _F ~= _ORIGINAL then
            return true
        end
    end

    return false
end

local function _CHECK_REPLACEMENTS()
    for _, _ITEM in ipairs(_WATCH) do
        local _OK, _CURRENT = _PCALL(_ITEM.getter)

        if _OK and _CURRENT ~= _ITEM.original then
            return true
        end
    end

    return false
end

local function _CHECK()
    if _CHECK_GLOBALS() then
        return true
    end

    if _CHECK_GUI() then
        return true
    end

    if _CHECK_CLOSURES() then
        return true
    end

    if _CHECK_METATABLE() then
        return true
    end

    if _CHECK_REPLACEMENTS() then
        return true
    end

    return false
end

local function _REJECT()
    if _TRIPPED then
        return
    end

    _TRIPPED = true
    _ACTIVE = false

    _PCALL(function()
        if _P then
            _P:Kick("Session integrity verification failed.")
        end
    end)
end

local _MT_OK, _MT = _PCALL(_RAW, game)

if _MT_OK and _TYPE(_MT) == "table" then
    _BASE_MT.__namecall = _MT.__namecall
    _BASE_MT.__index = _MT.__index
    _BASE_MT.__newindex = _MT.__newindex
end

_SNAP("HttpGet", function()
    return game.HttpGet
end)

_SNAP("loadstring", function()
    return _GET("loadstring")
end)

_SNAP("getrawmetatable", function()
    return _GET("getrawmetatable")
end)

_SNAP("islclosure", function()
    return _GET("islclosure") or _GET("is_l_closure")
end)

_SNAP("getgenv", function()
    return _GET("getgenv")
end)

local _OK, _FOUND = _PCALL(_CHECK)

if not _OK or _FOUND then
    _REJECT()
    return
end

task.spawn(function()
    local _START = os.clock()

    while _ACTIVE and _P and _P.Parent and os.clock() - _START < 30 do
        task.wait(5)

        if not _ACTIVE then
            break
        end

        local _CHECK_OK, _FOUND_NOW = _PCALL(_CHECK)

        if not _CHECK_OK or _FOUND_NOW then
            _REJECT()
            break
        end
    end

    _ACTIVE = false
end)
