local PLACE_ID = "138857780930989"
local GATEWAY = "https://ys-hub-protection-gateway-production.up.railway.app/v1/"

local DECOY = table.concat({
    "⠀⠀⠀⠀⠀⢀⣤⠖⠒⠒⠒⢒⡒⠒⠒⠒⠒⠒⠲⠦⠤⢤⣤⣄⣀⠀⠀⠀⠀⠀",
    "⠀⠀⠀⠀⣠⠟⠀⢀⠠⣐⢭⡐⠂⠬⠭⡁⠐⠒⠀⠀⣀⣒⣒⠐⠈⠙⢦⣄⠀⠀",
    "⠀⠀⠀⣰⠏⠀⠐⠡⠪⠂⣁⣀⣀⣀⡀⠰⠀⠀⠀⢨⠂⠀⠀⠈⢢⠀⠀⢹⠀⠀",
    "⠀⣠⣾⠿⠤⣤⡀⠤⡢⡾⠿⠿⠿⣬⣉⣷⠀⠀⢀⣨⣶⣾⡿⠿⠆⠤⠤⠌⡳⣄",
    "⣰⢫⢁⡾⠋⢹⡙⠓⠦⠤⠴⠛⠀⠀⠈⠁⠀⠀⠀⢹⡀⠀⢠⣄⣤⢶⠲⠍⡎⣾",
    "⢿⠸⠸⡇⠶⢿⡙⠳⢦⣄⣀⠐⠒⠚⣞⢛⣀⡀⠀⠀⢹⣶⢄⡀⠀⣸⡄⠠⣃⣿",
    "⠈⢷⣕⠋⠀⠘⢿⡶⣤⣧⡉⠙⠓⣶⠿⣬⣀⣀⣐⡶⠋⣀⣀⣬⢾⢻⣿⠀⣼⠃",
    "⠀⠀⠙⣦⠀⠀⠈⠳⣄⡟⠛⠿⣶⣯⣤⣀⣀⣏⣉⣙⣏⣉⣸⣧⣼⣾⣿⠀⡇⠀",
    "⠀⠀⠀⠘⢧⡀⠀⠀⠈⠳⣄⡀⣸⠃⠉⠙⢻⠻⠿⢿⡿⢿⡿⢿⢿⣿⡟⠀⣧⠀",
    "⠀⠀⠀⠀⠀⠙⢦⣐⠤⣒⠄⣉⠓⠶⠤⣤⣼⣀⣀⣼⣀⣼⣥⠿⠾⠛⠁⠀⢿⠀",
    "⠀⠀⠀⠀⠀⠀⠀⠈⠙⠦⣭⣐⠉⠴⢂⡤⠀⠐⠀⠒⠒⢀⡀⠀⠄⠁⡠⠀⢸⠀",
    "⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠈⠙⠲⢤⣀⣀⠉⠁⠀⠀⠀⠒⠒⠒⠉⠀⢀⡾⠀",
    "⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠉⠉⠛⠲⠦⠤⠤⠤⠤⠴⠞⠋⠀⠀"
}, "\n")

local function validDecoy(value)
    if type(value) ~= "string" or value == "" then
        return false
    end

    local _, lineCount = value:gsub("\n", "")
    return lineCount == 12 and value:sub(1, #"⠀⠀⠀⠀⠀") == "⠀⠀⠀⠀⠀"
end

local fetch

local function returnDecoy()
    local ok, body = pcall(function()
        return fetch(".get", true)
    end)

    if ok and validDecoy(body) then
        return body
    end

    return DECOY
end

local placeOk, actualPlaceId = pcall(function()
    return game.PlaceId
end)

if not game or not placeOk or tostring(actualPlaceId) ~= PLACE_ID then
    return DECOY
end

local env = _G
if type(getgenv) == "function" then
    local ok, value = pcall(getgenv)
    if ok and type(value) == "table" then
        env = value
    end
end

local compiler = env.loadstring or loadstring
if type(compiler) ~= "function" then
    return DECOY
end

local requestFunction = env.request or env.http_request
if type(requestFunction) ~= "function" and type(env.syn) == "table" then
    requestFunction = env.syn.request
end
if type(requestFunction) ~= "function" and type(env.http) == "table" then
    requestFunction = env.http.request
end
if type(requestFunction) ~= "function" then
    requestFunction = request
end
if type(requestFunction) ~= "function" then
    requestFunction = http_request
end

local function waitRetry()
    pcall(function()
        if type(task) == "table" and type(task.wait) == "function" then
            task.wait(0.5)
        end
    end)
end

local function getHeader(headers, name)
    if type(headers) ~= "table" then
        return nil
    end

    for key, value in pairs(headers) do
        if string.lower(tostring(key)) == string.lower(name) then
            return tostring(value)
        end
    end
end

fetch = function(route, acceptDecoy)
    local url = GATEWAY .. route .. "?placeId=" .. PLACE_ID
    local lastError = "Gateway request failed."

    for attempt = 1, 2 do
        local body
        local headers

        if type(requestFunction) == "function" then
            local ok, result = pcall(requestFunction, {
                Url = url,
                Method = "GET",
                Headers = {
                    Accept = "text/plain",
                    ["Cache-Control"] = "no-cache"
                },
                Timeout = 20
            })

            if ok and type(result) == "table" then
                local status = tonumber(result.StatusCode or result.Status or result.status_code or result.status)
                body = result.Body or result.body
                headers = result.Headers or result.headers

                if status == 429 and not acceptDecoy then
                    return nil, "Gateway rate limit reached."
                end

                if status and status ~= 200 and not (acceptDecoy and status == 404) then
                    lastError = "Gateway returned HTTP " .. tostring(status) .. "."
                    body = nil
                end
            else
                lastError = "Executor HTTP request failed."
            end
        else
            local ok, result = pcall(function()
                return game:HttpGet(url)
            end)

            if ok and type(result) == "string" then
                body = result
            else
                lastError = "HttpGet request failed."
            end
        end

        if type(body) == "string" and #body > 0 then
            local expected = getHeader(headers, "X-Resource-SHA256")
            local expectedBytes = tonumber(getHeader(headers, "X-Resource-Bytes"))
            local cryptApi = env.crypt or (type(env.syn) == "table" and env.syn.crypt)
            local hashFunction = type(cryptApi) == "table" and cryptApi.hash

            if expected and expectedBytes and type(hashFunction) == "function" then
                local hashOk, digest = pcall(hashFunction, body, "sha256")

                if not hashOk or type(digest) ~= "string" or
                    expectedBytes ~= #body or
                    string.lower(digest) ~= string.lower(expected) then
                    return nil, "Gateway integrity verification failed."
                end
            end

            return body
        end

        if attempt == 1 then
            waitRetry()
        end
    end

    return nil, lastError
end

local function compile(source)
    local ok, chunk = pcall(compiler, source)
    if ok and type(chunk) == "function" then
        return chunk
    end
end

local guardSource = fetch("guard")
if type(guardSource) ~= "string" then
    return returnDecoy()
end

local guardChunk = compile(guardSource)
if not guardChunk then
    return returnDecoy()
end

local guardOk, guardResult = pcall(guardChunk)
if not guardOk or guardResult ~= true then
    return returnDecoy()
end

local source = fetch("script")
if type(source) ~= "string" then
    return returnDecoy()
end

local chunk = compile(source)
if not chunk then
    return returnDecoy()
end

local runOk, result = pcall(chunk)
if not runOk then
    return returnDecoy()
end

return result