using System.Reflection;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Umbraco.Cms.Core.Models.PublishedContent;
using Umbraco.Cms.Core.Services;

namespace Umbraco.Community.AdvancedPermissions.Preview;

/// <summary>
/// Puts <see cref="AdvancedPreviewAccessEvaluator"/> in place of Umbraco's own website-preview access check,
/// on the Umbraco versions that have one.
/// </summary>
/// <remarks>
/// Umbraco added the check (<c>Umbraco.Cms.Core.Preview.IPreviewAccessEvaluator</c>) in 18.3.0 as a security
/// fix. The package still supports Umbraco 18.0.0, where the interface does not exist, so it cannot be
/// referenced at compile time. Instead it is looked up at startup and, when present, implemented by a runtime
/// proxy that forwards to the package's evaluator. On older versions Umbraco does not check preview access at
/// all, so there is nothing to replace.
/// </remarks>
public static class PreviewAccessHook
{
    /// <summary>The full name of Umbraco's preview access interface.</summary>
    public const string UmbracoHookInterfaceName = "Umbraco.Cms.Core.Preview.IPreviewAccessEvaluator";

    /// <summary>
    /// Finds Umbraco's preview access interface in the running Umbraco version.
    /// </summary>
    /// <returns>The interface, or <see langword="null"/> on versions before 18.3.0.</returns>
    public static Type? FindUmbracoHook() =>
        typeof(IPreviewService).Assembly.GetType(UmbracoHookInterfaceName, throwOnError: false);

    /// <summary>
    /// Replaces every registration of the preview access interface with a proxy over
    /// <see cref="AdvancedPreviewAccessEvaluator"/>.
    /// </summary>
    /// <param name="services">The service collection.</param>
    /// <param name="hookInterface">
    /// The preview access interface, normally from <see cref="FindUmbracoHook"/>; <see langword="null"/> when
    /// the running Umbraco version has none.
    /// </param>
    /// <returns><see langword="true"/> when the hook was registered.</returns>
    public static bool Register(IServiceCollection services, Type? hookInterface)
    {
        if (hookInterface is null)
        {
            return false;
        }

        services.TryAddSingleton<AdvancedPreviewAccessEvaluator>();
        services.RemoveAll(hookInterface);
        services.AddSingleton(
            hookInterface,
            serviceProvider => EvaluatorProxy.Create(
                hookInterface,
                serviceProvider.GetRequiredService<AdvancedPreviewAccessEvaluator>()));

        return true;
    }

    /// <summary>
    /// Implements Umbraco's preview access interface at runtime by forwarding its methods to
    /// <see cref="AdvancedPreviewAccessEvaluator"/>.
    /// </summary>
    /// <remarks>
    /// Must not be sealed and must keep a parameterless constructor: <see cref="DispatchProxy"/> generates a
    /// subclass of it.
    /// </remarks>
    internal class EvaluatorProxy : DispatchProxy
    {
        private AdvancedPreviewAccessEvaluator? _evaluator;

        /// <summary>
        /// Creates a proxy implementing <paramref name="hookInterface"/> over <paramref name="evaluator"/>.
        /// </summary>
        /// <param name="hookInterface">The interface to implement.</param>
        /// <param name="evaluator">The evaluator that answers.</param>
        /// <returns>The proxy.</returns>
        public static object Create(Type hookInterface, AdvancedPreviewAccessEvaluator evaluator)
        {
            var proxy = DispatchProxy.Create(hookInterface, typeof(EvaluatorProxy));
            ((EvaluatorProxy)proxy)._evaluator = evaluator;
            return proxy;
        }

        /// <inheritdoc />
        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args) =>
            (targetMethod?.Name, args) switch
            {
                (nameof(AdvancedPreviewAccessEvaluator.CanPreviewDocument), [IPublishedContent content]) =>
                    _evaluator!.CanPreviewDocument(content),
                (nameof(AdvancedPreviewAccessEvaluator.CanPreviewElement), [IPublishedElement element]) =>
                    _evaluator!.CanPreviewElement(element),
                _ => throw new NotSupportedException(
                    $"Advanced Permissions does not implement {targetMethod?.DeclaringType?.Name}.{targetMethod?.Name}. " +
                    "Umbraco's preview access interface has changed; update the package."),
            };
    }
}
