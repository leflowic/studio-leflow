#pragma once

#include <juce_core/juce_core.h>
#include <juce_cryptography/juce_cryptography.h>

// Which computer this is, for the one-computer licence lock.
// Windows' MachineGuid (set at install, survives updates; a Windows reinstall
// makes a new one - the user can then move the licence from the plugin).
// Only a salted SHA-256 of it leaves the machine, never the id itself.
namespace device
{
    inline juce::String id()
    {
        static const juce::String cached = []
        {
            juce::String raw;
           #if JUCE_WINDOWS
            raw = juce::WindowsRegistry::getValue ("HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography\\MachineGuid", {},
                                                   juce::WindowsRegistry::WoW64_64bit);
           #endif
            if (raw.trim().isEmpty()) // shouldn't happen on Windows; stable enough as a fallback
                raw = juce::SystemStats::getComputerName() + "|" + juce::SystemStats::getLogonName();
            return juce::SHA256 (("flowline-device-v1:" + raw.trim().toLowerCase()).toUTF8()).toHexString();
        }();
        return cached;
    }

    // Hardware marks for the free-trial check (X-Flowline-Hw): the motherboard id
    // and the system disk id, each hashed. Unlike the install id above they don't
    // change with a registry edit. Comma-separated SHA-256 hex.
    inline juce::String hardware()
    {
        static const juce::String cached = []
        {
            juce::StringArray raw;
            raw.add (juce::SystemStats::getUniqueDeviceID());
            raw.addArray (juce::SystemStats::getMachineIdentifiers (juce::SystemStats::MachineIdFlags::fileSystemId));
            juce::StringArray out;
            for (auto& r : raw)
                if (r.trim().isNotEmpty())
                    out.addIfNotAlreadyThere (juce::SHA256 (("flowline-hw-v1:" + r.trim().toLowerCase()).toUTF8()).toHexString());
            return out.joinIntoString (",");
        }();
        return cached;
    }
}
