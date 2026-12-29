namespace Umbraco.Community.AdvancedPermissions.Data.Repositories;

/// <summary>
/// Saves general rules and rules for one document type together.
/// </summary>
public interface IPermissionRuleRepository
{
    /// <summary>
    /// Replaces the given rules, all or nothing.
    /// </summary>
    /// <param name="changes">The rules to replace.</param>
    /// <param name="cancellationToken">Token to support cancellation.</param>
    /// <returns>A task that completes once everything is stored.</returns>
    /// <exception cref="PermissionRuleConcurrencyException">
    /// At least one rule changed since the caller read it. Nothing was written.
    /// </exception>
    /// <exception cref="ArgumentException">
    /// The same rule is in the list twice, or a rule for a document type has a permission that can't be limited to
    /// one. Thrown before any database work.
    /// </exception>
    Task SaveManyAsync(IReadOnlyList<PermissionRuleChange> changes, CancellationToken cancellationToken = default);
}
