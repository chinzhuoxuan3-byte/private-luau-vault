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


local function sha256(value)
    local bits = bit32
    if type(bits) ~= "table" or type(bits.band) ~= "function" or
        type(bits.bxor) ~= "function" or type(bits.bnot) ~= "function" or
        type(bits.rshift) ~= "function" or type(bits.rrotate) ~= "function" then
        return nil
    end

    local band, bxor = bits.band, bits.bxor
    local bnot, rshift, rrotate = bits.bnot, bits.rshift, bits.rrotate
    local MOD = 4294967296
    local K = {
        0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5,
        0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5,
        0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3,
        0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
        0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC,
        0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA,
        0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7,
        0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
        0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13,
        0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85,
        0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3,
        0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
        0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5,
        0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3,
        0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208,
        0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2
    }

    local function add(...)
        local total = 0
        for i = 1, select("#", ...) do
            total = (total + select(i, ...)) % MOD
        end
        return total
    end

    local bitLength = #value * 8
    local high = math.floor(bitLength / MOD)
    local low = bitLength % MOD
    local padding = (56 - ((#value + 1) % 64)) % 64
    local data = value .. string.char(128) .. string.rep("\0", padding)
    data = data ..
        string.char(
            math.floor(high / 16777216) % 256,
            math.floor(high / 65536) % 256,
            math.floor(high / 256) % 256,
            high % 256,
            math.floor(low / 16777216) % 256,
            math.floor(low / 65536) % 256,
            math.floor(low / 256) % 256,
            low % 256
        )

    local h0, h1, h2, h3 = 0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A
    local h4, h5, h6, h7 = 0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19
    local words = {}

    for offset = 1, #data, 64 do
        for i = 1, 16 do
            local p = offset + (i - 1) * 4
            local a, b, c, d = string.byte(data, p, p + 3)
            words[i] = a * 16777216 + b * 65536 + c * 256 + d
        end

        for i = 17, 64 do
            local x, y = words[i - 15], words[i - 2]
            local s0 = bxor(bxor(rrotate(x, 7), rrotate(x, 18)), rshift(x, 3))
            local s1 = bxor(bxor(rrotate(y, 17), rrotate(y, 19)), rshift(y, 10))
            words[i] = add(words[i - 16], s0, words[i - 7], s1)
        end

        local a, b, c, d = h0, h1, h2, h3
        local e, f, g, h = h4, h5, h6, h7

        for i = 1, 64 do
            local s1 = bxor(bxor(rrotate(e, 6), rrotate(e, 11)), rrotate(e, 25))
            local choose = bxor(band(e, f), band(bnot(e), g))
            local t1 = add(h, s1, choose, K[i], words[i])
            local s0 = bxor(bxor(rrotate(a, 2), rrotate(a, 13)), rrotate(a, 22))
            local majority = bxor(bxor(band(a, b), band(a, c)), band(b, c))
            local t2 = add(s0, majority)

            h, g, f, e = g, f, e, add(d, t1)
            d, c, b, a = c, b, a, add(t1, t2)
        end

        h0, h1, h2, h3 = add(h0, a), add(h1, b), add(h2, c), add(h3, d)
        h4, h5, h6, h7 = add(h4, e), add(h5, f), add(h6, g), add(h7, h)
    end

    return string.format(
        "%08x%08x%08x%08x%08x%08x%08x%08x",
        h0, h1, h2, h3, h4, h5, h6, h7
    )
end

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

                if not status then
                    lastError = "Gateway response did not include an HTTP status."
                    body = nil
                elseif status == 429 and not acceptDecoy then
                    return nil, "Gateway rate limit reached."
                elseif acceptDecoy and status ~= 404 then
                    lastError = "Decoy endpoint returned an unexpected status."
                    body = nil
                elseif not acceptDecoy and status ~= 200 then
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
            if not acceptDecoy then
                local expected = getHeader(headers, "X-Resource-SHA256")
                local expectedBytes = tonumber(getHeader(headers, "X-Resource-Bytes"))

                if expected or expectedBytes then
                    if type(expected) ~= "string" or #expected ~= 64 or
                        not expected:match("^[%x]+$") or
                        not expectedBytes or expectedBytes % 1 ~= 0 or
                        expectedBytes ~= #body then
                        return nil, "Gateway integrity metadata is invalid."
                    end

                    local cryptApi = env.crypt or (type(env.syn) == "table" and env.syn.crypt)
                    local hashFunction = type(cryptApi) == "table" and cryptApi.hash
                    local digest

                    if type(hashFunction) == "function" then
                        local hashOk, value = pcall(hashFunction, body, "sha256")
                        if hashOk and type(value) == "string" then
                            digest = string.lower(value)
                        end
                    end

                    if not digest then
                        digest = sha256(body)
                    end

                    if type(digest) ~= "string" or
                        string.lower(digest) ~= string.lower(expected) then
                        return nil, "Gateway integrity verification failed."
                    end
                elseif type(requestFunction) == "function" then
                    return nil, "Gateway integrity headers are missing."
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