local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local HttpService = game:GetService("HttpService")

local player = Players.LocalPlayer
local base = "https://ys-hub-protection-gateway-production.up.railway.app/"

local function reject(message)
    pcall(function()
        if player then
            player:Kick(message or "Session verification unavailable.")
        end
    end)
end

local function encode(value)
    return tostring(value):gsub("([^%w%-_%.~])", function(char)
        return string.format("%%%02X", string.byte(char))
    end)
end

if not player or game.JobId == "" then
    reject("Unable to identify the current game session.")
    return
end

local remote = ReplicatedStorage:WaitForChild("YSVaultSession", 20)
if not remote or not remote:IsA("RemoteFunction") then
    reject("Game server authorization is not installed.")
    return
end

local okTicket, ticket = pcall(function()
    return remote:InvokeServer()
end)

if not okTicket or type(ticket) ~= "string" or #ticket ~= 64 or not ticket:match("^[0-9a-f]+$") then
    reject("Unable to obtain a game session ticket.")
    return
end

local placeId = tostring(game.PlaceId)
local userId = tostring(player.UserId)
local jobId = tostring(game.JobId)

local redeemUrl = base .. "v1/session/redeem?ticket=" .. encode(ticket)
    .. "&placeId=" .. encode(placeId)
    .. "&userId=" .. encode(userId)
    .. "&jobId=" .. encode(jobId)

local okRedeem, redeemBody = pcall(function()
    return game:HttpGet(redeemUrl)
end)

if not okRedeem or type(redeemBody) ~= "string" then
    reject("Session redemption failed.")
    return
end

local okJson, redeemData = pcall(function()
    return HttpService:JSONDecode(redeemBody)
end)

if not okJson or type(redeemData) ~= "table"
    or type(redeemData.session) ~= "string"
    or #redeemData.session ~= 64
    or not redeemData.session:match("^[0-9a-f]+$") then
    reject("Session ticket is invalid or expired.")
    return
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
    reject("Script runtime unavailable.")
    return
end

local session = encode(redeemData.session)

local function fetch(path)
    local url = base .. "v2/" .. path
        .. "?placeId=" .. encode(placeId)
        .. "&userId=" .. encode(userId)
        .. "&jobId=" .. encode(jobId)
        .. "&session=" .. session

    return game:HttpGet(url)
end

local okGuard, guardSource = pcall(fetch, "guard")
if not okGuard or type(guardSource) ~= "string" or #guardSource == 0 then
    reject("Session integrity verification unavailable.")
    return
end

local okGuardCompile, guardChunk = pcall(compiler, guardSource)
if not okGuardCompile or type(guardChunk) ~= "function" then
    reject("Session integrity verification failed.")
    return
end

local okGuardRun, guardPassed = pcall(guardChunk)
if not okGuardRun or guardPassed ~= true then
    reject("Session integrity verification failed.")
    return
end

local okSource, source = pcall(fetch, "script")
if not okSource or type(source) ~= "string" or #source == 0 then
    reject("Protected script delivery failed.")
    return
end

local okCompile, chunk = pcall(compiler, source)
if not okCompile or type(chunk) ~= "function" then
    reject("Protected script compilation failed.")
    return
end

local okExecution = pcall(chunk)
if not okExecution then
    reject("Protected script execution failed.")
end
