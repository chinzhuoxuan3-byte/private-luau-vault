local PLACE_ID = 138857780930989

if game.PlaceId ~= PLACE_ID then
    return
end

local ENDPOINT = "https://ys-hub-protection-gateway-production.up.railway.app/v1/script"
local HTTP_GET = game.HttpGet
local LOAD_STRING = loadstring
local IS_L_CLOSURE = islclosure or is_l_closure
local RAW_METATABLE = getrawmetatable
local DEBUG_INFO = (type(debug) == "table" and debug.getinfo) or getinfo

local ENV = _G
if type(getgenv) == "function" then
    local envOk, env = pcall(getgenv)
    if envOk and type(env) == "table" then
        ENV = env
    end
end

local function isLuaClosure(fn)
    if type(fn) ~= "function" then
        return false
    end

    if type(IS_L_CLOSURE) == "function" then
        local ok, result = pcall(IS_L_CLOSURE, fn)
        if ok and result == true then
            return true
        end
    end

    if type(DEBUG_INFO) == "function" then
        local ok, info = pcall(DEBUG_INFO, fn)
        if ok and type(info) == "table" and info.what then
            return info.what ~= "C"
        end
    end

    return false
end

local function captureCheck()
    local markers = {
        "hookRequest",
        "_XbSnifferLoaded",
        "S_S_Imported",
    }

    for _, name in ipairs(markers) do
        local value = ENV[name]
        if value ~= nil and value ~= false then
            return name
        end
    end

    if ENV.isCapturing == true then
        return "isCapturing"
    end

    local guiOk, captureGui = pcall(function()
        return game:GetService("CoreGui"):FindFirstChild("Capture_CodePreview_Window", true)
    end)

    if guiOk and captureGui then
        return "Capture_CodePreview_Window"
    end

    if isLuaClosure(HTTP_GET) then
        return "HttpGet hook"
    end

    if isLuaClosure(LOAD_STRING) then
        return "loadstring hook"
    end

    if type(RAW_METATABLE) == "function" then
        local mtOk, mt = pcall(RAW_METATABLE, game)
        if mtOk and type(mt) == "table" and isLuaClosure(mt.__namecall) then
            return "__namecall hook"
        end
    end

    return nil
end

local detected = captureCheck()
if detected then
    warn("[Vault] Capture environment detected; request aborted:", detected)
    return
end

local requestOk, source = pcall(function()
    return game:HttpGet(ENDPOINT .. "?placeId=" .. tostring(PLACE_ID))
end)

if not requestOk or type(source) ~= "string" or source == "" then
    warn("[Vault] HTTP request failed")
    return
end

detected = captureCheck()
if detected then
    warn("[Vault] Capture environment detected; source discarded:", detected)
    return
end

if #source > 4 * 1024 * 1024 then
    warn("[Vault] Source exceeds the allowed size")
    return
end

if type(LOAD_STRING) ~= "function" then
    warn("[Vault] loadstring is unavailable")
    return
end

local compileOk, compile, compileError = pcall(LOAD_STRING, source)
if not compileOk or type(compile) ~= "function" then
    warn("[Vault] Compile failed:", compileError or compile)
    return
end

local success, err = pcall(compile)
if not success then
    warn("[Vault] Script execution failed:", err)
end
