# Asks for the local seed admin password (typed by the user, never stored) and queues the corpus syncs.
$env:LUMIGAP_ADMIN_EMAIL = "admin@lumigap.com"
$sec = Read-Host "Local seed admin password for admin@lumigap.com" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
$env:LUMIGAP_ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
Write-Host ("password length read: " + $env:LUMIGAP_ADMIN_PASSWORD.Length)
try {
    python -X utf8 "$PSScriptRoot\ingest_corpus.py" --base http://localhost:4000 @args
} finally {
    Remove-Item Env:LUMIGAP_ADMIN_PASSWORD -ErrorAction SilentlyContinue
}
