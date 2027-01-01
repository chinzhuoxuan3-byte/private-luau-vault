local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local HttpService = game:GetService("HttpService")

local GATEWAY_URL = "https://ys-hub-protection-gateway-production.up.railway.app/v1/session/issue"
local EXPECTED_PLACE_ID = 138857780930989
local SERVER_SECRET = script:GetAttribute("SERVER_SECRET")
local REQUEST_COOLDOWN = 8

if type(SERVER_SECRET) ~= "string" or #SERVER_SECRET < 32 then
    warn("[YSVault] Missing or invalid SERVER_SECRET script attribute.")
    return
end

local remote = ReplicatedStorage:FindFirstChild("YSVaultSession")
if remote and not remote:IsA("RemoteFunction") then
    remote:Destroy()
    remote = nil
end

if not remote then
    remote = Instance.new("RemoteFunction")
    remote.Name = "YSVaultSession"
    remote.Parent = ReplicatedStorage
end

local lastRequest = {}

remote.OnServerInvoke = function(player)
    if game.PlaceId ~= EXPECTED_PLACE_ID or game.JobId == "" then
        return nil
    end

    if not player or player.Parent ~= Players then
        return nil
    end

    local now = os.clock()
    local previous = lastRequest[player.UserId] or 0
    if now - previous < REQUEST_COOLDOWN then
        return nil
    end

    lastRequest[player.UserId] = now

    local requestBody = HttpService:JSONEncode({
        placeId = tostring(game.PlaceId),
        userId = tostring(player.UserId),
        jobId = tostring(game.JobId),
    })

    local ok, response = pcall(function()
        return HttpService:RequestAsync({
            Url = GATEWAY_URL,
            Method = "POST",
            Headers = {
                ["Content-Type"] = "application/json",
                ["X-YS-Vault-Server-Key"] = SERVER_SECRET,
            },
            Body = requestBody,
        })
    end)

    if not ok or not response or not response.Success then
        warn("[YSVault] Session ticket request failed.")
        return nil
    end

    local decodedOk, decoded = pcall(function()
        return HttpService:JSONDecode(response.Body)
    end)

    if not decodedOk or type(decoded) ~= "table"
        or type(decoded.ticket) ~= "string"
        or #decoded.ticket ~= 64
        or not decoded.ticket:match("^[0-9a-f]+$") then
        warn("[YSVault] Session ticket response was invalid.")
        return nil
    end

    return decoded.ticket
end

Players.PlayerRemoving:Connect(function(player)
    lastRequest[player.UserId] = nil
end)
