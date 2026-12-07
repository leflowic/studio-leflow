; Flowline - Windows installer (Inno Setup 6)
; Build: ..\build.ps1  (or: ISCC.exe installer\flowline.iss)
; Installs the VST3 into the standard folder every DAW scans
; (C:\Program Files\Common Files\VST3) and, optionally, the standalone app.

#ifndef BuildDir
  #define BuildDir "C:\lfbuild\plugin\LeFlowLive_artefacts\Release"
#endif
#define AppName "Flowline"
#define AppVersion "0.4.0"
#define Publisher "Studio LeFlow"

[Setup]
AppId={{6B1F3C2E-4A7D-4E8B-9C55-1F2E3D4C5B6A}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher={#Publisher}
AppPublisherURL=https://studioleflow.com
AppSupportURL=https://studioleflow.com/kontakt
DefaultDirName={autopf}\Studio LeFlow\Flowline
DefaultGroupName=Studio LeFlow
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\dist
OutputBaseFilename=Flowline-Setup-{#AppVersion}
SetupIconFile=flowline.ico
UninstallDisplayIcon={app}\Flowline.exe
UninstallDisplayName={#AppName}
WizardStyle=modern
WizardImageFile=wizard.bmp
WizardSmallImageFile=wizard-small.bmp
WizardImageStretch=yes
Compression=lzma2/max
SolidCompression=yes
CloseApplications=yes
VersionInfoCompany={#Publisher}
VersionInfoDescription={#AppName} installer
VersionInfoVersion={#AppVersion}

[Languages]
Name: "sr"; MessagesFile: "SerbianLatin.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[CustomMessages]
sr.CompVst3=VST3 plugin (FL Studio, Cubase i ostali DAW-ovi)
en.CompVst3=VST3 plugin (FL Studio, Cubase and other DAWs)
sr.CompStandalone=Samostalna aplikacija (test bez DAW-a)
en.CompStandalone=Standalone app (test without a DAW)
sr.DawRunning=FL Studio ili Cubase je otvoren. Zatvorite ga pre instalacije, pa kliknite OK. Posle instalacije u DAW-u pokrenite pretragu pluginova.
en.DawRunning=FL Studio or Cubase is running. Close it before installing, then click OK. After installing, rescan plugins in your DAW.

[Components]
Name: "vst3"; Description: "{cm:CompVst3}"; Types: full compact custom; Flags: fixed
Name: "standalone"; Description: "{cm:CompStandalone}"; Types: full

[Files]
Source: "{#BuildDir}\VST3\Flowline.vst3\*"; DestDir: "{commoncf64}\VST3\Flowline.vst3"; Components: vst3; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#BuildDir}\Standalone\Flowline.exe"; DestDir: "{app}"; Components: standalone; Flags: ignoreversion
Source: "Uputstvo.txt"; DestDir: "{app}"; Flags: ignoreversion isreadme

[Icons]
Name: "{autoprograms}\Studio LeFlow\Flowline"; Filename: "{app}\Flowline.exe"; Components: standalone
Name: "{autoprograms}\Studio LeFlow\Flowline uputstvo"; Filename: "{app}\Uputstvo.txt"

[InstallDelete]
; versions before 0.3.0 were called "LeFlow Live": remove them so the DAW doesn't list the plugin twice
Type: filesandordirs; Name: "{commoncf64}\VST3\LeFlow Live.vst3"
Type: files; Name: "{app}\LeFlow Live.exe"
Type: files; Name: "{autoprograms}\Studio LeFlow\LeFlow Live.lnk"
Type: files; Name: "{autoprograms}\Studio LeFlow\LeFlow Live uputstvo.lnk"

[UninstallDelete]
Type: dirifempty; Name: "{commoncf64}\VST3\Flowline.vst3"

[Code]
function IsRunning(const ExeName: String): Boolean;
var
  ResultCode: Integer;
begin
  // tasklist exits 0 either way; find decides if the exe is in the list
  Result := Exec(ExpandConstant('{cmd}'), '/C tasklist /FI "IMAGENAME eq ' + ExeName + '" | find /I "' + ExeName + '" >NUL',
                 '', SW_HIDE, ewWaitUntilTerminated, ResultCode) and (ResultCode = 0);
end;

function DawRunning(): Boolean;
begin
  Result := IsRunning('FL64.exe') or IsRunning('FL.exe') or IsRunning('Cubase15.exe') or IsRunning('Cubase14.exe')
         or IsRunning('Cubase13.exe') or IsRunning('Cubase12.exe');
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  // the DAW keeps the old .vst3 loaded and locked while it runs
  while DawRunning() do
  begin
    if MsgBox(CustomMessage('DawRunning'), mbInformation, MB_OKCANCEL) = IDCANCEL then
    begin
      Result := CustomMessage('DawRunning');
      Exit;
    end;
  end;
end;
