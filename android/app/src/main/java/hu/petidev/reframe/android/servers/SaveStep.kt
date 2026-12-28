package hu.petidev.reframe.android.servers

/** What *Save* in the form does next. */
sealed interface SaveStep {
    data class Invalid(val problem: AddressProblem) : SaveStep

    data class Taken(val by: Server) : SaveStep

    data class Check(val address: Address) : SaveStep

    /** HTTP that the user did not ask for: saved only after a second *Save*. */
    data class Confirm(val origin: Origin) : SaveStep

    data class Save(val origin: Origin) : SaveStep
}

private fun takenBy(origin: Origin, editing: Server?, servers: List<Server>) =
    servers.find { it.origin == origin && it.id != editing?.id }

fun beforeCheck(text: String, editing: Server?, servers: List<Server>): SaveStep {
    val address = when (val parsed = parseAddress(text)) {
        is Parsed.Bad -> return SaveStep.Invalid(parsed.problem)
        is Parsed.Ok -> parsed.address
    }
    val typed = address.scheme?.let(address::origin) ?: return SaveStep.Check(address)
    takenBy(typed, editing, servers)?.let { return SaveStep.Taken(it) }
    // Only the name changed: a server that is off can still be renamed.
    return if (typed == editing?.origin) SaveStep.Save(typed) else SaveStep.Check(address)
}

fun afterCheck(address: Address, found: Origin, editing: Server?, servers: List<Server>): SaveStep {
    takenBy(found, editing, servers)?.let { return SaveStep.Taken(it) }
    val unasked = address.scheme == null && found.scheme == Scheme.HTTP
    return if (unasked) SaveStep.Confirm(found) else SaveStep.Save(found)
}
