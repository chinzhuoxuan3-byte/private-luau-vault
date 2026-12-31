if game.PlaceId ~= 138857780930989 then
    return
end

local ENDPOINT = "https://ys-hub-protection-gateway-production.up.railway.app/v1/script"

local ok, source = pcall(function()
    return game:HttpGet(ENDPOINT .. "?placeId=" .. tostring(game.PlaceId))
end)

if not ok or type(source) ~= "string" or source == "" then
    warn("[Vault] HTTP request failed")
    return
end

local compile = loadstring(source)
if type(compile) ~= "function" then
    warn("[Vault] Compile failed")
    return
end

local success, err = pcall(compile)
if not success then
    warn("[Vault] Script execution failed:", err)
end
