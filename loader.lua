if game.PlaceId ~= 7797557521 then
    return
end

local ENDPOINT = "https://REPLACE-WITH-RAILWAY-DOMAIN/v1/script"

local Ok, Source = pcall(function()
    return game:HttpGet(
        ENDPOINT .. "?placeId=" .. tostring(game.PlaceId)
    )
end)

if not Ok or type(Source) ~= "string" or Source == "" then
    return
end

local Compile = loadstring(Source)

if type(Compile) ~= "function" then
    return
end

pcall(Compile)
