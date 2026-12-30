package hu.petidev.reframe.android.servers

import hu.petidev.reframe.android.certs.Question

/** What *Save* in the form does next. */
sealed interface SaveStep {
    data class Invalid(val problem: AddressProblem) : SaveStep

    data class Taken(val by: Server) : SaveStep

    data class Check(val address: Address) : SaveStep

    /** HTTP that the user did not ask for: saved only after a second *Save*. */
    data class Confirm(val origin: Origin) : SaveStep

    /** The certificate needs the user's yes, and then another check. */
    data class Ask(val failed: CheckResult.Failed, val question: Question) : SaveStep

    data class Failed(val failed: CheckResult.Failed) : SaveStep

    /** Only the name changed. */
    data object Rename : SaveStep

    data class Save(val origin: Origin, val certificate: String? = null) : SaveStep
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
    // Without a check: a server that is off can still be renamed.
    return if (typed == editing?.origin) SaveStep.Rename else SaveStep.Check(address)
}

fun afterCheck(address: Address, result: CheckResult, editing: Server?, servers: List<Server>): SaveStep =
    when (result) {
        is CheckResult.Found -> {
            val taken = takenBy(result.origin, editing, servers)
            val unasked = address.scheme == null && result.origin.scheme == Scheme.HTTP
            when {
                taken != null -> SaveStep.Taken(taken)
                unasked -> SaveStep.Confirm(result.origin)
                else -> SaveStep.Save(result.origin, result.certificate)
            }
        }
        is CheckResult.Failed -> {
            val question = (result.failure as? Failure.Untrusted)?.question
            val taken = takenBy(result.origin, editing, servers)
            when {
                question == null -> SaveStep.Failed(result)
                taken != null -> SaveStep.Taken(taken)
                else -> SaveStep.Ask(result, question)
            }
        }
    }
