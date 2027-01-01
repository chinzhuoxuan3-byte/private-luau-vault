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

local compiler = env.loadstring or loadstring
if type(compiler) ~= "function" then
    stop("Script runtime unavailable.")
    return
end

local function fetch(name)
    local ok, body = pcall(function()
        return game:HttpGet(gateway .. name .. "?placeId=" .. placeId)
    end)

    if not ok or type(body) ~= "string" or #body == 0 then
        return nil
    end

    return body
end

local guardSource = fetch("guard")
if not guardSource then
    stop("Protection check unavailable.")
    return
end

local okGuardCompile, guardChunk = pcall(compiler, guardSource)
if not okGuardCompile or type(guardChunk) ~= "function" then
    stop("Protection check could not start.")
    return
end

local okGuardRun, guardPassed = pcall(guardChunk)
if not okGuardRun or guardPassed ~= true then
    stop("Environment verification failed.")
    return
end

local source = fetch("script")
if not source then
    stop("Protected script unavailable.")
    return
end

local okCompile, chunk = pcall(compiler, source)
if not okCompile or type(chunk) ~= "function" then
    stop("Protected script could not be compiled.")
    return
end

chunk()
