local Players = game:GetService("Players")
local player = Players.LocalPlayer
local gateway = "https://ys-hub-protection-gateway-production.up.railway.app/v1/"
local placeId = tostring(game.PlaceId)

local function stop(message)
    pcall(function()
        if player then
            player:Kick(message or "Protected loader unavailable.")
        end
    end)
end

local env = _G
pcall(function()
    if type(getgenv) == "function" then
        local value = getgenv()
        if type(value) == "table" then
            env = value
        end
    end
end)

local compiler
if type(env.loadstring) == "function" then
    compiler = env.loadstring
elseif type(loadstring) == "function" then
    compiler = loadstring
end

if type(compiler) ~= "function" then
    stop("Script runtime unavailable.")
    return
end

local function pause()
    pcall(function()
        if task and type(task.wait) == "function" then
            task.wait(0.45)
        end
    end)
end

local function fetch(name)
    local url = gateway .. name .. "?placeId=" .. placeId
    for attempt = 1, 2 do
        local ok, body = pcall(function()
            return game:HttpGet(url)
        end)
        if ok and type(body) == "string" and #body > 0 then
            return body
        end
        if attempt == 1 then pause() end
    end
    return nil
end

local function compile(source)
    local ok, result = pcall(compiler, source)
    if ok and type(result) == "function" then
        return result
    end
    return nil
end

local guardSource = fetch("guard")
if not guardSource then
    stop("Protection check unavailable.")
    return
end

local guardChunk = compile(guardSource)
if not guardChunk then
    stop("Protection check could not start.")
    return
end

local okGuard, guardPassed = pcall(guardChunk)
if not okGuard or guardPassed ~= true then
    stop("Environment verification failed.")
    return
end

local source = fetch("script")
if not source then
    stop("Protected script unavailable.")
    return
end

local chunk = compile(source)
if not chunk then
    stop("Protected script could not be compiled.")
    return
end

chunk()
