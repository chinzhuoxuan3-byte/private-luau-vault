local PLACE_ID = "138857780930989"
local GATEWAY = "https://ys-hub-protection-gateway-production.up.railway.app/v1/"

local function stop(message)
    pcall(warn, "[Private Luau Vault] " .. tostring(message))
    return nil
end

if tostring(game.PlaceId) ~= PLACE_ID then
    return stop("This loader is not enabled for this PlaceId.")
end

local env = _G
if type(getgenv) == "function" then
    local ok, value = pcall(getgenv)
    if ok and type(value) == "table" then env = value end
end

local compiler = env.loadstring or loadstring
if type(compiler) ~= "function" then
    return stop("This executor does not provide loadstring.")
end

local requestFunction = env.request or env.http_request
if type(requestFunction) ~= "function" and type(env.syn) == "table" then
    requestFunction = env.syn.request
end
if type(requestFunction) ~= "function" and type(env.http) == "table" then
    requestFunction = env.http.request
end
if type(requestFunction) ~= "function" then requestFunction = request end
if type(requestFunction) ~= "function" then requestFunction = http_request end
if type(requestFunction) ~= "function" then
    return stop("A header-capable request/http_request API is required.")
end

local licenseKey = env.VAULT_LICENSE_KEY or env.PRIVATE_LUAU_VAULT_KEY
if type(licenseKey) ~= "string" or licenseKey == "" then
    local read = env.readfile or readfile
    if type(read) == "function" then
        local ok, value = pcall(read, "PrivateLuauVault/license.key")
        if ok and type(value) == "string" then licenseKey = value:gsub("%s+", "") end
    end
end
if type(licenseKey) ~= "string" or #licenseKey ~= 64 or licenseKey:match("[^%x]") then
    return stop("Set getgenv().VAULT_LICENSE_KEY to your 64-character license key.")
end

local cryptApi = env.crypt or (type(env.syn) == "table" and env.syn.crypt)
local hashFunction = type(cryptApi) == "table" and cryptApi.hash
if type(hashFunction) ~= "function" then
    return stop("This executor must support crypt.hash SHA-256 verification.")
end

local function header(headers, name)
    if type(headers) ~= "table" then return nil end
    for key, value in pairs(headers) do
        if string.lower(tostring(key)) == string.lower(name) then return tostring(value) end
    end
end

local function waitRetry()
    if task and type(task.wait) == "function" then task.wait(0.5) end
end

local function fetch(route)
    for attempt = 1, 2 do
        local ok, response = pcall(requestFunction, {
            Url = GATEWAY .. route,
            Method = "GET",
            Headers = { Authorization = "Bearer " .. licenseKey, Accept = "text/plain", ["Cache-Control"] = "no-cache" },
            Timeout = 20,
        })
        if ok and type(response) == "table" then
            local status = tonumber(response.StatusCode or response.Status or response.status_code or response.status)
            local body = response.Body or response.body
            local headers = response.Headers or response.headers
            if status == 200 and type(body) == "string" and #body > 0 then
                local bytes = tonumber(header(headers, "X-Resource-Bytes"))
                local expected = header(headers, "X-Resource-SHA256")
                local hashOk, digest = pcall(hashFunction, body, "sha256")
                if bytes == #body and hashOk and type(digest) == "string" and string.lower(digest) == string.lower(tostring(expected or "")) then
                    return body
                end
                return nil, "Gateway integrity verification failed."
            end
            if status and status >= 400 and status < 500 then
                return nil, "License rejected or access denied (HTTP " .. tostring(status) .. ")."
            end
        end
        if attempt == 1 then waitRetry() end
    end
    return nil, "Gateway request failed."
end

local function compile(source)
    local ok, chunk = pcall(compiler, source)
    if ok and type(chunk) == "function" then return chunk end
end

local guardSource, guardError = fetch("guard")
if not guardSource then return stop(guardError or "Environment guard download failed.") end
local guardChunk = compile(guardSource)
if not guardChunk then return stop("Environment guard compilation failed.") end
local guardOk, guardResult = pcall(guardChunk)
if not guardOk or guardResult ~= true then return stop("Environment verification failed.") end

local source, sourceError = fetch("script")
if not source then return stop(sourceError or "Protected source download failed.") end
local chunk = compile(source)
if not chunk then return stop("Protected source compilation failed.") end
local ok, result = pcall(chunk)
if not ok then return stop("Protected source runtime error: " .. tostring(result)) end
return result
