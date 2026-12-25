' Flow - hidden development launcher
' Starts `npm run dev` (server + Vite + Electron) with no console window.
' Output is appended to logs\dev.log so problems can still be diagnosed.

Option Explicit

Dim fso, shell, projectDir, logsDir, logFile, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

' This file lives in <project>\scripts\, so the project root is two levels up.
projectDir = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
logsDir = projectDir & "\logs"
logFile = logsDir & "\dev.log"

If Not fso.FolderExists(logsDir) Then
    fso.CreateFolder(logsDir)
End If

cmd = "cmd.exe /c ""cd /d """ & projectDir & """ && npm run dev >> """ & logFile & """ 2>&1"""

' 0 = hidden window, False = do not wait for it to finish
shell.Run cmd, 0, False
