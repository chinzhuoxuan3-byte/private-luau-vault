local Players = game:GetService("Players")
local Player = Players.LocalPlayer
local BaseEnv = _G
local Env = BaseEnv
local Active = true
local Tripped = false
local Watched = {}
local BaseMeta = {}

local function safeGet(fn)
    local ok, value = pcall(fn)
    if ok then return value end
    return nil
end

pcall(function()
    if type(getgenv) == "function" then
        local value = getgenv()
        if type(value) == "table" then Env = value end
    end
end)

local function global(name)
    local ok, value = pcall(function() return Env[name] end)
    if ok and value ~= nil then return value end
    return BaseEnv[name]
end

local function requestDecoy()
    local url = "https://ys-hub-protection-gateway-production.up.railway.app/v1/.get?placeId=" ..
        tostring(game and game.PlaceId or "")
    local requestFunction = global("request") or global("http_request")
    if type(requestFunction) ~= "function" then
        local synApi = global("syn")
        requestFunction = type(synApi) == "table" and synApi.request or nil
    end
    if type(requestFunction) ~= "function" then
        local httpApi = global("http")
        requestFunction = type(httpApi) == "table" and httpApi.request or nil
    end

    if type(requestFunction) == "function" then
        pcall(requestFunction, {
            Url = url,
            Method = "GET",
            Headers = { Accept = "text/plain", ["Cache-Control"] = "no-cache" },
            Timeout = 10
        })
    else
        pcall(function()
            return game:HttpGet(url)
        end)
    end
end

local function kick()
    if Tripped then return end
    Tripped = true
    Active = false
    pcall(function()
        Env.__PV_GUARD_TRIPPED = true
    end)
    requestDecoy()
end

local function closureKind(fn)
    if type(fn) ~= "function" then return nil end

    local isLua = global("islclosure") or global("is_l_closure")
    if type(isLua) == "function" then
        local ok, result = pcall(isLua, fn)
        if ok and result == true then return "Lua" end
    end

    local dbg = type(debug) == "table" and debug.getinfo or global("getinfo")
    if type(dbg) == "function" then
        local ok, info = pcall(dbg, fn)
        if ok and type(info) == "table" then return info.what end
    end

    return nil
end

local function checkMarkers()
    local flags = {
        "hookRequest", "_XbSnifferLoaded", "S_S_Imported", "isCapturing",
        "HttpSpyLoaded", "HTTPSPY_LOADED", "HttpLoggerLoaded",
        "RequestSpyLoaded", "RequestCaptureLoaded", "_httpSpyLoaded",
        "_requestSpyLoaded"
    }

    for _, name in ipairs(flags) do
        local value = global(name)
        if value ~= nil and value ~= false then return true end
    end

    local related = {"saveResponse", "updateStatus", "syncRecordsWithFiles"}
    local found = 0
    for _, name in ipairs(related) do
        if type(global(name)) == "function" then found += 1 end
    end

    return found >= 2
end

local function checkGui()
    local names = {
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

    local descendants = safeGet(function()
        return game:GetService("CoreGui"):GetDescendants()
    end)

    if type(descendants) ~= "table" then return false end

    for _, item in ipairs(descendants) do
        local name = safeGet(function() return item.Name end)
        if type(name) == "string" then
            local normalized = string.lower(name):gsub("[^%w]", "")
            if names[normalized] then return true end
        end
    end

    return false
end

local function apiTargets()
    local targets = {}

    local function add(name, getter)
        local value = safeGet(getter)
        targets[#targets + 1] = {
            name = name,
            getter = getter,
            original = type(value) == "function" and value or nil
        }
    end

    add("game.HttpGet", function() return game.HttpGet end)
    add("game.HttpGetAsync", function() return game.HttpGetAsync end)
    add("request", function() return global("request") end)
    add("http_request", function() return global("http_request") end)
    add("syn.request", function()
        local value = global("syn")
        return type(value) == "table" and value.request or nil
    end)
    add("http.request", function()
        local value = global("http")
        return type(value) == "table" and value.request or nil
    end)

    return targets
end

local function snapshot()
    Watched = apiTargets()

    local raw = global("getrawmetatable") or getrawmetatable
    if type(raw) == "function" then
        local mt = safeGet(function() return raw(game) end)
        if type(mt) == "table" then
            for _, key in ipairs({"__namecall", "__index", "__newindex"}) do
                BaseMeta[key] = mt[key]
            end
        end
    end
end

local function checkReplacements()
    for _, item in ipairs(Watched) do
        local current = safeGet(item.getter)
        if current ~= item.original then return true end
    end

    local raw = global("getrawmetatable") or getrawmetatable
    if type(raw) == "function" then
        local mt = safeGet(function() return raw(game) end)
        if type(mt) == "table" then
            for _, key in ipairs({"__namecall", "__index", "__newindex"}) do
                if BaseMeta[key] ~= nil and mt[key] ~= BaseMeta[key] then
                    return true
                end
            end
        end
    end

    return false
end

local function checkHookShapes()
    local luaApis = 0
    for _, item in ipairs(Watched) do
        local current = safeGet(item.getter)
        if type(current) == "function" and closureKind(current) == "Lua" then
            luaApis += 1
        end
    end

    local luaMeta = 0
    local raw = global("getrawmetatable") or getrawmetatable
    if type(raw) == "function" then
        local mt = safeGet(function() return raw(game) end)
        if type(mt) == "table" then
            for _, key in ipairs({"__namecall", "__index", "__newindex"}) do
                if type(mt[key]) == "function" and closureKind(mt[key]) == "Lua" then
                    luaMeta += 1
                end
            end
        end
    end

    return luaApis >= 2 or (luaApis >= 1 and luaMeta >= 1) or luaMeta >= 2
end

local function check()
    if checkMarkers() then return true end
    if checkGui() then return true end
    if checkReplacements() then return true end
    if checkHookShapes() then return true end
    return false
end

snapshot()

local ok, suspicious = pcall(check)
if not ok or suspicious then
    kick()
    return false
end

task.spawn(function()
    while Active and Player and Player.Parent do
        task.wait(4)
        if not Active then break end

        local checkOk, found = pcall(check)
        if not checkOk or found then
            kick()
            break
        end
    end
end)

return true
