# Asks for the local seed student password (typed by the user, never stored) and runs collect.py for the features given,
# e.g.  .\run_collect.ps1 ai01 ai02 ai03
$env:LUMIGAP_EMAIL = "student@fpt.edu.vn"
$sec = Read-Host "Local seed password for student@fpt.edu.vn" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
$env:LUMIGAP_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
Write-Host ("password length read: " + $env:LUMIGAP_PASSWORD.Length)
try {
    foreach ($f in $args) {
        python -X utf8 "$PSScriptRoot\collect.py" --base http://localhost:4000 --book "$PSScriptRoot\AI_Gold_Cases.xlsx" $f
    }
} finally {
    Remove-Item Env:LUMIGAP_PASSWORD -ErrorAction SilentlyContinue
}
